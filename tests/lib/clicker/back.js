browser.menus.create({ id: 'one', title: 'Clicker works here', contexts: ['page', 'link', 'tab'] })
browser.menus.onClicked.addListener(info => browser.tabs.create({ url: `about:blank#${info.menuItemId}` }))
