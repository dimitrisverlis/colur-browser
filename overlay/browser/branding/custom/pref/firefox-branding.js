/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Our default settings. Firefox loads this file after its own firefox.js, so these values win.

// First start. Our own setup guide takes the place of Firefox's welcome pages.
pref("startup.homepage_override_url", "");
pref("startup.homepage_welcome_url", "");
pref("startup.homepage_welcome_url.additional", "");
pref("browser.aboutwelcome.enabled", false);

// The language of the computer, if we have it. The setup guide asks as well.
pref("intl.locale.requested", "");

// Updates: a look every quarter of an hour, for as long as the browser is open (update-watch.sys.mjs). The engine makes one of its own once a day, and
// says so when that has failed for ten days.
pref("custom.update.every", 900);
pref("app.update.interval", 86400);
pref("app.update.promptWaitTime", 0);
pref("app.update.url.manual", "{{downloadPage}}");
pref("app.update.url.details", "{{website}}");
pref("app.update.checkInstallTime.days", 2);
pref("app.update.badgeWaitTime", 0);
// Several people can have their browser open here all day. A new version is fetched all the same, and comes in when none
// is open (patches/people.patch, updates.mjs).
pref("app.update.checkOnlyInstance.enabled", false);

// Websites see "Firefox/<version>" followed by our own name: honest, and they still work.
pref("general.useragent.compatMode.firefox", true);

// Windows 11 glass behind the window frame.
pref("widget.windows.mica", true);

// Nothing about the person or their use goes to Mozilla: no statistics, studies or experiments.
pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.server", "");
pref("toolkit.telemetry.archive.enabled", false);
pref("app.normandy.enabled", false);
pref("app.shield.optoutstudies.enabled", false);
pref("nimbus.rollouts.enabled", false);
pref("nimbus.telemetry.targetingContextEnabled", false);
pref("dom.private-attribution.submission.enabled", false);

// Whoever finds a warning about a dangerous page wrong tells Google itself, and not by way of Mozilla. The address for
// harmful programs leads to a site that is gone.
pref("browser.safebrowsing.provider.google4.reportPhishMistakeURL", "https://safebrowsing.google.com/safebrowsing/report_error/?url=");
pref("browser.safebrowsing.provider.google4.reportMalwareMistakeURL", "");
// Google would hear the name, the address and the fingerprint of each program that somebody downloads, to say whether it is
// harmful. It answers only a program with a key of its own, and we have none yet. This line goes when there is one.
pref("browser.safebrowsing.downloads.remote.enabled", false);

// With whom the browser talks by itself (tests/quiet.test.mjs). What is left serves safety, films and networks that ask
// for a sign-in. Everything else is off:
// In which country somebody is. That service of Mozilla is gone anyway.
pref("browser.region.network.url", "");
pref("browser.region.update.enabled", false);
// Parts that Mozilla would add to this browser later. Only we do that.
pref("extensions.systemAddon.update.enabled", false);
pref("extensions.systemAddon.update.url", "");
pref("browser.newtabpage.trainhopAddon.xpiBaseURL", "");
// Which extensions somebody has, once a day, only for their stars and pictures. New versions are looked for without it.
pref("extensions.getAddons.cache.enabled", false);

// No sponsored content and no promotions.
pref("browser.topsites.contile.enabled", false);
pref("browser.newtabpage.activity-stream.showSponsored", false);
pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
pref("browser.newtabpage.activity-stream.asrouter.providers.message-groups", "{\"id\":\"message-groups\",\"enabled\":false}");
pref("browser.newtabpage.activity-stream.asrouter.providers.onboarding", "{\"id\":\"onboarding\",\"enabled\":false}");
pref("browser.newtabpage.activity-stream.asrouter.providers.cfr", "{\"id\":\"cfr\",\"enabled\":false}");
pref("browser.newtabpage.activity-stream.asrouter.providers.messaging-experiments", "{\"id\":\"messaging-experiments\",\"enabled\":false}");
pref("browser.vpn_promo.enabled", false);
pref("browser.promo.focus.enabled", false);
pref("browser.discovery.enabled", false);
pref("browser.uitour.enabled", false);
pref("extensions.htmlaboutaddons.recommendations.enabled", false);

// Whoever has an account at Mozilla can have the same favourites, history, passwords and addresses on their phone and on other
// computers, with Firefox there or with this browser (account.sys.mjs). Nobody is asked to make one, and without one nothing of
// it runs. To turn this off again would sign everybody out.
pref("identity.fxaccounts.enabled", true);
// No settings travel: ours and those of Firefox would overwrite each other, also the answer about crash reports. No extensions:
// the one against adverts that somebody chose here would come into their Firefox. No cards.
pref("services.sync.registerEngines", "Password,Bookmarks,Form,History,Tab,Addresses");
pref("services.sync.engine.addresses.available", true);
pref("services.sync.engine.creditcards.available", false, locked);
// None of Firefox's own windows and buttons for it, and nothing that would tell Mozilla more than the account needs.
pref("identity.fxaccounts.toolbar.enabled", false);
pref("identity.fxaccounts.toolbar.defaultVisible", false);
pref("identity.fxaccounts.toolbar.pxiToolbarEnabled", false);
pref("identity.fxaccounts.telemetry.clientAssociationPing.enabled", false);
pref("identity.fxaccounts.pairing.enabled", false);
pref("identity.fxaccounts.commands.remoteTabManagement.enabled", false);
pref("services.sync.syncedTabs.showRemoteIcons", false);

// The button that turns a website into a program looks like the one for downloads.
pref("browser.taskbarTabs.enabled", false);

// An answer in JSON is a page with a text, as in Chrome. Firefox has a viewer for it, which looks like Firefox, and which belongs to the browser: an
// extension that uses the page would lose it there.
pref("devtools.jsonview.enabled", false);

// Pasting code into the web console needs a confirmation first.
pref("devtools.selfxss.count", 5);

// Alt and a press on a link fetches what lies behind it, as in Chrome (keys.mjs has all the other keys).
pref("browser.altClickSave", true);

// ---- Our own window

// Firefox puts an entry for private windows into the start menu of Windows by itself. This says that it did so already.
pref("browser.privacySegmentation.createdShortcut", true);

// Nothing of Firefox may show before our window is ready: neither its drawn start window nor an empty one.
pref("browser.startup.preXulSkeletonUI", false);
pref("browser.startup.blankWindow", false);

// When the whole browser fell over, it comes back by itself and sends the report then, if the person agreed to that in
// the guide (autoSubmit2). Firefox looks for reports that wait only in its test versions.
pref("browser.crashReports.unsubmittedCheck.enabled", true);
// Firefox would also ask Mozilla which waiting reports it would like to have. Ours never go there.
pref("browser.crashReports.onDemand", false);

// Where people send word when something goes wrong. Without a real address nobody is asked to (report.mjs).
pref("custom.report.address", "{{reportUrl}}");

// The extension of ours for Chrome (bridge.sys.mjs): its number, and its page in the store as soon as it has one. Without a number
// nobody sees anything of it.
pref("custom.bridge.id", "{{bridgeId}}");
pref("custom.bridge.store", "{{bridgeStore}}");

// Our own settings. Glass, easy mode and names beside the buttons are explained in the settings window.
pref("custom.glass", true);
pref("custom.easy", false);
pref("custom.toolbar.names", false);
// Where every part of the window stands (layout.mjs): nothing for the usual arrangement, the name of one that is ready, or a description.
pref("custom.layout", "");
pref("custom.layout.only", false);
pref("custom.shape.density", "usual");
pref("custom.shape.corners", "usual");
pref("custom.shape.gap", "usual");
pref("custom.shape.letters", "");
pref("custom.shape.cover", "usual");
// The name of a theme, or "own" with a hue and how strong it is (themes.sys.mjs). Behind the home page stands a drawing ("theme"), photographs of the
// person ("own"), new ones from the internet ("net") or nothing ("none"). What somebody has changed about them is written down as in home-look.mjs.
pref("custom.theme", "blue");
pref("custom.theme.own", "190 60");
pref("custom.home.picture", "theme");
pref("custom.home.drawing", "");
pref("custom.home.photos", "");
pref("custom.home.favourites", true);
pref("custom.home.clock", true);
pref("custom.home.places", true);
pref("custom.home.last", true);
pref("custom.home.phone", true);
// Where each part of the home page stands (home-layout.mjs), for whoever has arranged it.
pref("custom.home.layout", "");
pref("custom.pages.sleep", 0);
// What the browser can do besides showing pages, for whoever wants less of it (features.mjs).
pref("custom.has.passwords", true);
pref("custom.has.phone", true);
pref("custom.has.people", true);
pref("custom.has.account", true);
pref("custom.has.bridge", true);
pref("custom.has.translation", true);
pref("custom.has.reading", true);
pref("custom.has.windows", true);
pref("custom.has.proposals", true);
pref("custom.has.memory", true);

// The open pages stand in a list at the side. Whoever wants them at the top changes the second one.
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", true);
pref("sidebar.verticalTabs.dragToPinPromo.dismissed", true);
pref("sidebar.visibility", "always-show");
pref("sidebar.main.tools", "");
pref("sidebar.animation.enabled", false);
pref("sidebar.revamp.round-content-area", false);

// The home page is ready at once, so no second one has to wait in the background.
pref("browser.newtab.preload", false);
pref("browser.startup.homepage.abouthome_cache.enabled", false);

// The glass that Windows makes for whole windows, and solid colours for whoever turned transparency off.
pref("widget.windows.mica.toplevel-backdrop", 2);
pref("layout.css.prefers-reduced-transparency.enabled", true);

// What Firefox shows in places where ours stands now.
pref("browser.toolbars.bookmarks.visibility", "never");
pref("browser.download.autohideButton", false);
pref("browser.shell.checkDefaultBrowser", false);
// The offer to open the pages of the last time. Our home page has a button for it.
pref("browser.startup.couldRestoreSession.count", -1);
pref("browser.profiles.enabled", false);
pref("browser.tabs.splitView.enabled", false);
pref("browser.menu.share_url.allow", false);
pref("browser.tabs.groups.enabled", false);
pref("browser.tabs.dragDrop.createGroup.enabled", false);
pref("browser.tabs.groups.smart.enabled", false);
pref("browser.tabs.groups.smart.userEnabled", false);

// The box: what was typed goes only to the search engine, and it can calculate.
pref("browser.urlbar.suggest.calculator", true);
pref("browser.urlbar.trending.featureGate", false);
pref("browser.urlbar.suggest.trending", false);
pref("browser.urlbar.suggest.clipboard", false);
pref("browser.urlbar.richSuggestions.featureGate", false);
pref("browser.urlbar.quicksuggest.enabled", false);

// The browser says no to cookies by itself, in private windows too (cookie-answers.sys.mjs).
pref("cookiebanners.service.mode", 1);
pref("cookiebanners.service.mode.privateBrowsing", 1);
// Slow pages ask long after they have loaded.
pref("cookiebanners.bannerClicking.timeoutAfterLoad", 15000);

// What stands at the edges of printed pages. "1 / 3" needs no words. Printers leave about a sixth of an inch free (the
// numbers are hundredths), and a PDF that is printed later should have that room too.
pref("print.print_footerleft", "&P / &L");
pref("print.print_edge_top", 17);
pref("print.print_edge_left", 17);
pref("print.print_edge_right", 17);
pref("print.print_edge_bottom", 17);

// Our own clock and colours open at the fields of a page. Without this times have no picker at all, and colours get the
// old window of Windows.
pref("dom.forms.datetime.timepicker", true);
pref("dom.forms.html_color_picker.enabled", true);
// A list to choose from has the colours that the page gave it, on every system. On Linux and on a Mac the engine leaves that out, because it
// shows the list of the system there. Ours is the same everywhere.
pref("dom.forms.select.customstyling", true);
// The same for all other lists on a Mac. The system would only take over the names of their lines, and leave out our tiles, pictures and groups.
pref("widget.macos.allow-native-select", false);
pref("widget.macos.native-context-menus", false);
pref("widget.macos.native-anchored-menus", false);
// What the browser filled in has our blue behind it, in light and in dark pages.
pref("ui.-moz-autofill-background", "#e1eaff");
pref("ui.-moz-autofill-background.dark", "#1b3159");
// The list under a field offers neither Mozilla's service for e-mail addresses, nor to bring passwords from other
// browsers: to know whether there are any, the engine would look into their files with passwords, and nobody asked for
// that. Our own window for it (moving.mjs) stands in the guide and in the settings.
pref("signon.firefoxRelay.feature", "disabled");
pref("signon.showAutoCompleteImport", "");
// Addresses are filled into forms in every country. Mozilla has turned that on for fourteen of them.
pref("extensions.formautofill.addresses.supported", "on");

// A copy of everything is made and brought back on every system (copies.sys.mjs). On a Mac the engine has turned that off.
pref("browser.backup.archive.enabled", true);
pref("browser.backup.restore.enabled", true);

// Films with a lock play as far as somebody has given the key for them (the settings have a switch for it). On Linux the engine begins without.
pref("media.eme.enabled", true);

// Whoever presses one of our buttons can go on with the keyboard from there. The engine does it that way everywhere but on a Mac, where a button that waits for
// new keys would hear nothing.
pref("accessibility.mouse_focuses_formcontrol", 1);

// Searching a page marks every place at once.
pref("findbar.highlightAll", true);

// Its own picture tool. Ours draws the page itself (picture.mjs), so nothing of that one can appear.
pref("screenshots.browser.component.enabled", false);

// No chat robots.
pref("browser.ml.chat.enabled", false);
pref("browser.ml.chat.menu", false);
pref("browser.ml.chat.page", false);
pref("browser.ml.chat.shortcuts", false);
pref("browser.ml.linkPreview.enabled", false);

// A picture is added to a PDF without a question right away. Its description can be written from the button under it.
pref("pdfjs.enableNewAltTextWhenAddingImage", false);
// No descriptions of pictures by a model from Mozilla. It knows only English, so people would find it only there.
pref("pdfjs.enableAltText", false);

// No extension may touch the pages of the Chrome Web Store, or it could bring in others by itself, and not the page on which Google hands
// out all passwords. The rest of the list is Mozilla's.
pref("extensions.webextensions.restrictedDomains", "accounts-static.cdn.mozilla.net,accounts.firefox.com,addons.cdn.mozilla.net,addons.mozilla.org,api.accounts.firefox.com,chromewebstore.google.com,content.cdn.mozilla.net,discovery.addons.mozilla.org,oauth.accounts.firefox.com,passwords.google.com,profile.accounts.firefox.com,support.mozilla.org,sync.services.mozilla.com");
