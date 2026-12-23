// The browser that the installer carries: a 7z archive behind its own program code (scripts/setup.mjs puts it there).
#pragma once
#include <cstdint>
#include <functional>
#include <string>

class Archive {
 public:
  Archive() = default;
  Archive(const Archive&) = delete;
  ~Archive();

  /** Opens what the running program carries. False when a part of it is missing, as after a download that broke off. */
  bool Open();

  /** How much room it takes once it is unpacked. */
  uint64_t Size() const;

  /** Puts all of it into a folder. `tell` hears how far it is, from 0 to 1, and stops everything by returning false. */
  bool Unpack(const std::wstring& folder, const std::function<bool(double)>& tell);

  /** Whether the last `Unpack` failed because of what is inside, and not because of the disk. */
  bool IsDamaged() const { return isDamaged_; }

 private:
  struct Content;
  Content* content_ = nullptr;
  bool isDamaged_ = false;
};
