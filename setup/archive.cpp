#include "archive.h"

#include <windows.h>

#include <algorithm>
#include <atomic>
#include <mutex>
#include <set>
#include <thread>
#include <vector>

#include "7z.h"
#include "7zAlloc.h"
#include "7zCrc.h"

namespace {

/** The last bytes of the file: this mark, and how long the archive before it is. */
constexpr char MARK[8] = {'P', 'A', 'C', 'K', 'E', 'D', '0', '1'};
struct End {
  char mark[8];
  uint64_t size;
};

/** Most files are small, so a few of them are unpacked at the same time. */
constexpr unsigned MOST_THREADS = 4;

const ISzAlloc MEMORY = {SzAlloc, SzFree};

/** Reads the archive out of memory. The unpacker wants something that behaves like a file. */
struct Bytes {
  ISeekInStream vt;
  const Byte* data;
  size_t size;
  size_t at;
};

SRes ReadBytes(const ISeekInStream* stream, void* to, size_t* size) {
  Bytes* self = CONTAINER_FROM_VTBL(stream, Bytes, vt);
  *size = std::min(*size, self->size - self->at);
  memcpy(to, self->data + self->at, *size);
  self->at += *size;
  return SZ_OK;
}

SRes SeekBytes(const ISeekInStream* stream, Int64* position, ESzSeek from) {
  Bytes* self = CONTAINER_FROM_VTBL(stream, Bytes, vt);
  const Int64 base = from == SZ_SEEK_SET ? 0 : from == SZ_SEEK_CUR ? static_cast<Int64>(self->at) : static_cast<Int64>(self->size);
  const Int64 wanted = base + *position;
  if (wanted < 0 || wanted > static_cast<Int64>(self->size)) return SZ_ERROR_READ;
  self->at = static_cast<size_t>(wanted);
  *position = wanted;
  return SZ_OK;
}

/** Every thread reads on its own. */
class Reader {
 public:
  Reader(const Byte* data, size_t size) : bytes_{{ReadBytes, SeekBytes}, data, size, 0}, buffer_(1 << 18) {
    LookToRead2_CreateVTable(&look_, False);
    look_.buf = buffer_.data();
    look_.bufSize = buffer_.size();
    look_.realStream = &bytes_.vt;
    LookToRead2_Init(&look_);
  }
  ILookInStream* get() { return &look_.vt; }

 private:
  Bytes bytes_;
  std::vector<Byte> buffer_;
  CLookToRead2 look_;
};

/** Where the archive ends. A signature for the whole file, if there is one, comes behind it. */
size_t EndOf(const Byte* data, size_t size) {
  const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(data);
  if (size < sizeof(*dos) || dos->e_magic != IMAGE_DOS_SIGNATURE || dos->e_lfanew < 0 || size < dos->e_lfanew + sizeof(IMAGE_NT_HEADERS)) return 0;
  const auto* headers = reinterpret_cast<const IMAGE_NT_HEADERS*>(data + dos->e_lfanew);
  const auto& signature = headers->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_SECURITY];
  return signature.VirtualAddress && signature.VirtualAddress < size ? signature.VirtualAddress : size;
}

/** A name from the archive that stays inside the folder it is unpacked into. */
bool IsSafe(const std::wstring& name) {
  if (name.empty() || name.find(L':') != std::wstring::npos || name[0] == L'\\') return false;
  return (L"\\" + name + L"\\").find(L"\\..\\") == std::wstring::npos;
}

bool Write(const std::wstring& file, const Byte* data, size_t size, const FILETIME* time) {
  const HANDLE handle = CreateFileW(file.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (handle == INVALID_HANDLE_VALUE) return false;
  bool isWritten = true;
  while (size && isWritten) {
    DWORD done = 0;
    isWritten = WriteFile(handle, data, static_cast<DWORD>(std::min<size_t>(size, 1 << 24)), &done, nullptr) && done;
    data += done;
    size -= done;
  }
  if (isWritten && time) SetFileTime(handle, nullptr, nullptr, time);
  const DWORD problem = GetLastError();
  CloseHandle(handle);
  if (!isWritten) SetLastError(problem);
  return isWritten;
}

}  // namespace

struct Archive::Content {
  HANDLE file = INVALID_HANDLE_VALUE;
  HANDLE mapping = nullptr;
  const Byte* view = nullptr;
  const Byte* packed = nullptr;
  size_t size = 0;
  CSzArEx list{};
  bool isOpen = false;

  ~Content() {
    if (isOpen) SzArEx_Free(&list, &MEMORY);
    if (view) UnmapViewOfFile(view);
    if (mapping) CloseHandle(mapping);
    if (file != INVALID_HANDLE_VALUE) CloseHandle(file);
  }

  std::wstring NameOf(UInt32 index) const {
    std::wstring name(SzArEx_GetFileNameUtf16(&list, index, nullptr), L'\0');
    SzArEx_GetFileNameUtf16(&list, index, reinterpret_cast<UInt16*>(name.data()));
    name.pop_back();
    std::replace(name.begin(), name.end(), L'/', L'\\');
    return name;
  }
};

Archive::~Archive() { delete content_; }

bool Archive::Open() {
  delete content_;
  content_ = new Content;
  auto& c = *content_;

  wchar_t self[32768];
  GetModuleFileNameW(nullptr, self, ARRAYSIZE(self));
  c.file = CreateFileW(self, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
  LARGE_INTEGER whole{};
  if (c.file == INVALID_HANDLE_VALUE || !GetFileSizeEx(c.file, &whole)) return false;
  c.mapping = CreateFileMappingW(c.file, nullptr, PAGE_READONLY, 0, 0, nullptr);
  if (c.mapping) c.view = static_cast<const Byte*>(MapViewOfFile(c.mapping, FILE_MAP_READ, 0, 0, 0));
  if (!c.view) return false;

  // A signature begins at a round number, so there can be a few empty bytes before it.
  const size_t end = EndOf(c.view, static_cast<size_t>(whole.QuadPart));
  for (size_t gap = 0; gap < 8 && end > sizeof(End) + gap; gap++) {
    End last;
    memcpy(&last, c.view + end - gap - sizeof(End), sizeof(End));
    if (memcmp(last.mark, MARK, sizeof(MARK)) || last.size > end - gap - sizeof(End)) continue;
    c.size = static_cast<size_t>(last.size);
    c.packed = c.view + end - gap - sizeof(End) - c.size;
    break;
  }
  if (!c.packed) return false;

  CrcGenerateTable();
  SzArEx_Init(&c.list);
  Reader reader(c.packed, c.size);
  c.isOpen = SzArEx_Open(&c.list, reader.get(), &MEMORY, &MEMORY) == SZ_OK;
  return c.isOpen;
}

uint64_t Archive::Size() const { return content_ && content_->isOpen ? content_->list.UnpackPositions[content_->list.NumFiles] : 0; }

bool Archive::Unpack(const std::wstring& folder, const std::function<bool(double)>& tell) {
  const auto& c = *content_;
  const auto& list = c.list;
  isDamaged_ = false;

  std::set<std::wstring> folders;
  for (UInt32 n = 0; n < list.NumFiles; n++) {
    const std::wstring name = c.NameOf(n);
    if (!IsSafe(name)) {
      isDamaged_ = true;
      return false;
    }
    for (size_t at = name.find(L'\\'); at != std::wstring::npos; at = name.find(L'\\', at + 1)) folders.insert(name.substr(0, at));
    if (SzArEx_IsDir(&list, n)) folders.insert(name);
  }
  // In alphabetical order every folder comes after the one around it.
  for (const auto& name : folders) {
    if (!CreateDirectoryW((folder + L"\\" + name).c_str(), nullptr) && GetLastError() != ERROR_ALREADY_EXISTS) return false;
  }
  // Empty files belong to no block.
  for (UInt32 n = 0; n < list.NumFiles; n++) {
    if (list.FileToFolder[n] == static_cast<UInt32>(-1) && !SzArEx_IsDir(&list, n) && !Write(folder + L"\\" + c.NameOf(n), nullptr, 0, nullptr)) return false;
  }

  const double all = static_cast<double>(std::max<uint64_t>(Size(), 1));
  std::atomic<UInt32> next{0};
  std::atomic<uint64_t> done{0};
  std::atomic<bool> isStopped{false}, isBroken{false};
  std::atomic<DWORD> problem{0};

  const auto unpackBlocks = [&] {
    Reader reader(c.packed, c.size);
    std::vector<Byte> block;
    for (UInt32 n = next++; n < list.db.NumFolders && !isStopped; n = next++) {
      const size_t size = static_cast<size_t>(SzAr_GetFolderUnpackSize(&list.db, n));
      try {
        block.resize(size);
      } catch (...) {
        problem = ERROR_NOT_ENOUGH_MEMORY;
        isStopped = true;
        return;
      }
      if (const SRes result = SzAr_DecodeFolder(&list.db, n, reader.get(), list.dataPos, block.data(), size, &MEMORY); result != SZ_OK) {
        // Too little memory says nothing about the file.
        if (result == SZ_ERROR_MEM) problem = ERROR_NOT_ENOUGH_MEMORY;
        else isBroken = true;
        isStopped = true;
        return;
      }
      const UInt64 begin = list.UnpackPositions[list.FolderToFile[n]];
      for (UInt32 file = list.FolderToFile[n]; file < list.FolderToFile[n + 1] && !isStopped; file++) {
        if (SzArEx_IsDir(&list, file)) continue;
        const Byte* data = block.data() + (list.UnpackPositions[file] - begin);
        const size_t length = static_cast<size_t>(SzArEx_GetFileSize(&list, file));
        if (SzBitWithVals_Check(&list.CRCs, file) && CrcCalc(data, length) != list.CRCs.Vals[file]) {
          isBroken = isStopped = true;
          return;
        }
        FILETIME time{};
        const bool hasTime = SzBitWithVals_Check(&list.MTime, file);
        if (hasTime) time = {list.MTime.Vals[file].Low, list.MTime.Vals[file].High};
        if (!Write(folder + L"\\" + c.NameOf(file), data, length, hasTime ? &time : nullptr)) {
          problem = GetLastError();
          isStopped = true;
          return;
        }
        done += length;
      }
    }
  };

  std::vector<std::thread> threads;
  for (unsigned n = 0; n < std::clamp(std::thread::hardware_concurrency(), 1u, MOST_THREADS); n++) threads.emplace_back(unpackBlocks);
  // This thread only watches, so that `tell` never has to deal with several at once.
  bool isWanted = true;
  while (next < list.db.NumFolders + threads.size() && !isStopped) {
    isWanted = tell(done / all);
    if (!isWanted) isStopped = true;
    Sleep(30);
  }
  for (auto& thread : threads) thread.join();
  isDamaged_ = isBroken;
  SetLastError(problem);  // 0 when a person stopped it
  return isWanted && !isStopped && tell(1);
}
