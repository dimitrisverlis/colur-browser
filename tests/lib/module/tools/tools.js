// A page in the developer tools.
serve('tools', {
  title: () => new Promise(resolve => chrome.devtools.inspectedWindow.eval('document.title', resolve)),
  panel: () => new Promise(resolve => chrome.devtools.panels.create('Module', '', 'panel.html', panel => resolve(typeof panel.onShown.addListener))),
  side: () => new Promise(resolve => chrome.devtools.panels.elements.createSidebarPane('Module', side => resolve(typeof side.setHeight))),
  name: () => [chrome.runtime.getManifest().name, chrome.runtime.id.length].join(),
})
