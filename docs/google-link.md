# The link to somebody's account at Google

Once a day Google writes down for a person what their Chrome keeps at Google: favourites, pages to be read later, and the history of all of their devices. It does that for a program to which the person has given the permission, through its [Data Portability API](https://developers.google.com/data-portability). The code is `google-link.sys.mjs`, with its window in `google-connect.mjs`.

Google gives such a permission only to a program that it knows, and it does not know ours yet. Until then this works for whoever makes a small project of their own there. Everybody else sees none of it, and has the file from Google Takeout and the Chrome on their computer.

## A project of your own

Google calls this [personal mode](https://support.google.com/cloud/answer/15544987). It needs no approval, and only the account that made the project can use it.

1. Sign in to Google with the account whose Chrome you want to have here.
2. Open `https://console.cloud.google.com/auth/overview/personal`, and make a new project there.
3. As the kind of program choose the one for a computer («Desktop app»). Give it any name, agree to the policy, and press «Continue».
4. Press «Download JSON» with our browser. Google shows that key only once. A small window offers to use it, and waits for an answer.
5. Open `https://console.cloud.google.com/apis/library/dataportability.googleapis.com` and switch the API on for that project.
6. In our browser open the window «Phone», and press «Connect». On Google's page tick all three boxes, and choose 180 days.

If Google wants a billing account, the window for the phone says so and leads to the right page. Google's own page about the API asks for one. We have found no price.

If personal mode does not accept these permissions, a normal project does the same: `External` as its audience, the three permissions `dataportability.chrome.bookmarks`, `.history` and `.reading_list` under «Data access», and then «Publish app». Google then shows a page that says it has not checked the program, and at most 100 people can use it.

The key lies in the profile, locked by Windows, and is never part of this repository.

## What only a real account can show

Everything was tried with a Google of our own (`tests/lib/google.mjs`). Not known yet:

- whether personal mode accepts these permissions, and whether it works without a billing account
- how many files Google makes of one request, and what they are called
- how long the first one takes. Google says minutes to days
- whether the permission can be made to last longer for such a project. Near the end both ways stand in the window
- from which address a file from Google Takeout comes. We expect `takeout.google.com` and `takeout-download.usercontent.google.com`. If it is another one nobody is asked about the file by itself, but it can still be chosen by hand (`HOSTS` in `google-link.sys.mjs`)

## Before everybody can have it

Google has to check the program: its name, a web page and a page about privacy on a domain of its own, a film that shows how the permission is used, and for this kind of data possibly a yearly check of its safety by a company that costs money. Google itself speaks of about six weeks. Its rules allow the data only for what the person sees, and never for anybody else.
