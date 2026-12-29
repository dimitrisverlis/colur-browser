# The server side

One small program for three things:

- it takes **crash logs** and what people write in "Report a problem", and shows both on one private page,
- it tells every installed browser whether there is a **new version**, and hands it over,
- it forgets everything after 90 days, and never writes down who sent something.

It needs [Node 24](https://nodejs.org) and nothing else.

## Trying it on your own computer

```
PASSWORD="a long password of yours" node server.mjs
```

Then open http://127.0.0.1:8787. The name can be anything, the password is yours. In PowerShell: `$env:PASSWORD="…"; node server.mjs`.

## Putting it on a server

1. Copy this folder to the server, for example to `/opt/browser-server`.
2. Make a user for it and a folder for its data: `useradd -r browser`, `mkdir /var/lib/browser-server`, `chown browser /var/lib/browser-server`.
3. Let the system start it, `/etc/systemd/system/browser-server.service`:

   ```
   [Service]
   User=browser
   Environment=DATA=/var/lib/browser-server
   EnvironmentFile=/etc/browser-server
   ExecStart=/usr/bin/node /opt/browser-server/server.mjs
   Restart=always
   ProtectSystem=strict
   ReadWritePaths=/var/lib/browser-server
   NoNewPrivileges=true

   [Install]
   WantedBy=multi-user.target
   ```

   `/etc/browser-server` holds one line, `PASSWORD=…`, and only root may read it (`chmod 600`). Then `systemctl daemon-reload` and `systemctl enable --now browser-server`.
4. Put a web server with HTTPS in front of it. With Caddy that is all:

   ```
   browser.example.com {
     request_body {
       max_size 13MB
     }
     reverse_proxy 127.0.0.1:8787
   }
   ```

   The browser accepts only HTTPS. Turn off the access log for this name if you can: it would hold the addresses of the computers.

5. Write the address into `brand.json` (`crashUrl`, `reportUrl` with `/report` at the end, `updateHost`) and build the browser anew. Until then it sends nothing and asks for no updates.

## Giving out a new version

`node scripts/make-update.mjs https://<your address>/files/` makes two files in `obj-release/dist/update/`, for the system on which it runs: Windows, Linux and each kind of Mac have their own. Copy the large one first, then the note (`update-win-x64.xml` for Windows), both to `updates/` in the data folder (make it once: `mkdir /var/lib/browser-server/updates`). From that moment every browser on that system fetches it within a day.

To take a version back, delete its note. Browsers that have it already keep it.

## Tests

`node --test` in this folder.
