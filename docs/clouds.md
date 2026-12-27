# The locked file at Google, Microsoft or Dropbox

Whoever has their passwords in the locked file ([passwords.md](passwords.md)) can have the same file in their own Google Drive, OneDrive or Dropbox, from where a phone and other computers get it. There is no server of ours. These companies see one file that is locked.

## How it goes there

- `cloud.sys.mjs` signs in and has three ways to look for a file, to read one state of it and to write a new one. It knows nothing about passwords, so other things of a person could lie there in the same way.
- `vault-cloud.sys.mjs` makes both files alike: after each change a few seconds later, every five minutes while the passwords are open, and when the internet or the computer comes back. The program for passwords makes one of both (`meet` in `keeper.rs`), and nothing gets lost.
- **The order of the steps matters**, because a phone can write between any two of them, and some programs on phones only write over what lies there. `keys/tests/cloud.rs` tells these steps as thousands of stories. Whoever changes `turn` changes it there first.
- Google takes any new state, whoever has written since, so we look right before and right after, and read what came in between out of its list of older states. What came in between and does not open here, because another computer has just chosen a new main password, is put on top again, and somebody is asked about it. Dropbox refuses a state that does not follow the one that is there. Microsoft looks at that when an upload begins, so we look once more before its last piece.
- **Only what the program vouches for goes there.** Before each upload the browser asks it for the sum of the file of which it has everything (`sum`). So a file that something has damaged here never takes the place of the good one there, and neither does one that lacks something of ours. As long as something is wrong with the place of our own file nothing goes there at all, and the window says so.
- **What lies there can be anybody's.** Whoever gets into that account can neither open the locked file nor make one that counts here. A damaged one, or none at all, is written over: all of it has arrived, so nothing is missing. One with another main password waits until somebody types that, and when nobody can tell which of the two is the later one, they are asked, and ours stays unless they say something else (`whose` in `keeper.rs`). They can also say that it is none of theirs, and that counts for the very state about which they were asked: their phone can have written since. A file that never ends or that takes minutes to open is not even tried.
- **Before the main password changes** whatever lies there comes in first. A device that has not heard of the new one yet can only add something afterwards ([passwords.md](passwords.md)).
- After the file was opened anew, the last state that was known there is looked at once more. It can be another file by now.
- The permission is only for what this browser puts there itself (`drive.file`, `Files.ReadWrite.AppFolder`, a folder for the program at Dropbox). The key for it is locked by Windows (`secret.sys.mjs`), and nobody can use it on another computer. When somebody disconnects, Dropbox hears of it. Google has only a way that would end it on all of their computers, and Microsoft has none, so there the key is only forgotten here. In the settings of their account they can take the permission away for good.
- **Without any sign-in** the file can also move into a folder that Google Drive, OneDrive or Dropbox keep up to date on this computer.

## Before anybody can sign in

Each company gives a permission only to programs that it knows. Their numbers stand in `brand.json`, and as long as one is empty nobody sees that company in the window. The owner has to register the program, with an account of their own. It costs nothing.

| | Where | What to choose | What goes into `brand.json` |
|---|---|---|---|
| Google | [console.cloud.google.com](https://console.cloud.google.com/auth/clients) | A project, the Google Drive API switched on, the scope `drive.file`, a client of the kind «Desktop app», and the app published («In production»). This scope needs no check by Google. Only for the name and the picture on the page of the permission it wants to see a site with a privacy page | `googleId`, `googleKey` |
| Microsoft | [entra.microsoft.com](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade), «App registrations» | «Accounts in any organizational directory and personal Microsoft accounts», the platform «Mobile and desktop applications» with `http://localhost`, public client flows allowed, and the permission `Files.ReadWrite.AppFolder` | `microsoftId` |
| Dropbox | [dropbox.com/developers/apps](https://www.dropbox.com/developers/apps) | «Scoped access», «App folder», the permissions `files.metadata.read`, `files.content.read` and `files.content.write`, and these addresses: `http://localhost:17392`, `http://localhost:28461`, `http://localhost:39573`. For more than 50 people Dropbox wants to look at the program first | `dropboxId` |

`googleKey` is what Google calls the secret of the client. For a program on a computer it is none, because it lies in every copy of it; Google wants it all the same.

## Trying it

`tests/vault-cloud.test.mjs` has a Google Drive, a OneDrive and a Dropbox of our own (`tests/lib/clouds.mjs`), and a second program for passwords that plays the phone. Only the quick build believes them. The real three were never asked by a test. They have to be tried by hand once the program is registered, above all what OneDrive does with an upload that somebody else has overtaken (`createUploadSession` with `If-Match`), and so do Keepass2Android and KeePassium on a real phone: their buttons are named in `vault-cloud.mjs` as they stood in their sources in December 2026.
