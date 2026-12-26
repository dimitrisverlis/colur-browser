/* The trees of a document. First how somebody goes through its nodes, also through shadows and slots. Then the tree that screen readers hear of
 * it, in Chrome's words (Accessibility.getFullAXTree and the like). The engine makes that one in the process of the page when somebody asks for
 * it, and takes it down by itself when nobody holds it any more. */

import { clearTimeout, setTimeout } from 'resource://gre/modules/Timer.sys.mjs'
import { refuse } from '../errors.sys.mjs'
import { frameIdOf } from '../ids.sys.mjs'

const { DOCUMENT_FRAGMENT_NODE, ELEMENT_NODE } = Node
const { nsIAccessibleRole: roles, nsIAccessibleStates: state } = Ci

/* ---- Nodes */

/** `childNodes` as a list takes three times as long. */
export function nodesIn(node) {
  const all = []
  for (let child = node.firstChild; child; child = child.nextSibling) all.push(child)
  return all
}

/** Its attributes as Chrome's protocol lists them: name, value, name, value. */
export const attributesOf = element => (element.hasAttributes() ? element.getAttributeNames().flatMap(name => [name, element.getAttribute(name) ?? '']) : [])

/** The part of an element that only it can see. Those that the browser itself makes are left out. */
export function shadowOf(node) {
  const root = node.nodeType === ELEMENT_NODE ? node.openOrClosedShadowRoot : null
  return root && !root.isUAWidget() ? root : null
}

/** The frame that an element shows. A form also answers to the names of its fields, and one of these can be called just like this. */
export function frameOf({ browsingContext: frame }) {
  return BrowsingContext.isInstance(frame) ? frame : null
}

/** What is drawn inside of an element: that of its shadow, and in the slots there what was put into them. */
export function shownIn(node) {
  const shadow = shadowOf(node)
  if (shadow) return nodesIn(shadow)
  const given = node.localName === 'slot' && node.containingShadowRoot ? node.assignedNodes() : []
  return given.length ? given : nodesIn(node)
}

/** Everything below a node, also in shadows, in the order in which Chrome goes through it. */
export function* walk(node) {
  yield node
  const shadow = shadowOf(node)
  if (shadow) yield* walk(shadow)
  for (let child = node.firstChild; child; child = child.nextSibling) yield* walk(child)
}

/* ---- Roles */

/** Where ARIA has no word, Chrome has its own. They begin with a capital letter. */
const KINDS = {
  [roles.ROLE_COMBOBOX_LIST]: 'MenuListPopup',
  [roles.ROLE_DATE_EDITOR]: 'Date',
  [roles.ROLE_DEFINITION_LIST]: 'DescriptionList',
  [roles.ROLE_FORM]: 'generic',
  [roles.ROLE_INTERNAL_FRAME]: 'Iframe',
  [roles.ROLE_LABEL]: 'LabelText',
  [roles.ROLE_LISTITEM_MARKER]: 'ListMarker',
  [roles.ROLE_PASSWORD_TEXT]: 'textbox',
  [roles.ROLE_STATICTEXT]: 'StaticText',
  [roles.ROLE_SUMMARY]: 'DisclosureTriangle',
  [roles.ROLE_TEXT_LEAF]: 'StaticText',
  [roles.ROLE_TIME_EDITOR]: 'InputTime',
  [roles.ROLE_WHITESPACE]: 'LineBreak',
}
/** Like the tables below it has no parent: every other object also knows the word "constructor", and a page can have an element of that name. */
const ELEMENTS = {
  __proto__: null,
  abbr: 'Abbr',
  audio: 'Audio',
  canvas: 'Canvas',
  embed: 'EmbeddedObject',
  figcaption: 'Figcaption',
  img: 'image',
  legend: 'Legend',
  object: 'PluginObject',
  rt: 'RubyAnnotation',
  ruby: 'Ruby',
  video: 'Video',
}
/** Chrome's own numbers for them (ax_enums.mojom there). They never change. */
const NUMBERS = {
  __proto__: null,
  Abbr: 1, Audio: 6, Canvas: 10, ColorWell: 17, Date: 27, DescriptionList: 30, DisclosureTriangle: 37, EmbeddedObject: 80, Figcaption: 83,
  Iframe: 97, InputTime: 102, LabelText: 104, Legend: 108, LineBreak: 109, ListMarker: 116, MenuListPopup: 128, PluginObject: 136,
  RootWebArea: 144, Ruby: 148, RubyAnnotation: 149, StaticText: 158, Video: 182, alert: 2, alertdialog: 3, application: 4, article: 5,
  banner: 94, blockquote: 8, button: 9, caption: 11, cell: 13, checkbox: 14, code: 16, columnheader: 19, combobox: 20, comment: 23,
  complementary: 22, contentinfo: 85, definition: 29, deletion: 24, dialog: 35, document: 79, emphasis: 81, feed: 82, figure: 84, form: 87,
  generic: 88, grid: 92, gridcell: 212, group: 93, heading: 96, image: 99, insertion: 25, link: 110, list: 111, listbox: 112, listitem: 115,
  log: 117, main: 118, mark: 119, marquee: 120, math: 121, menu: 122, menubar: 123, menuitem: 124, menuitemcheckbox: 125,
  menuitemradio: 126, meter: 129, navigation: 130, none: 0, note: 131, option: 113, paragraph: 133, progressbar: 140, radio: 141,
  radiogroup: 142, region: 143, row: 145, rowgroup: 146, rowheader: 147, scrollbar: 150, search: 152, searchbox: 153, separator: 157,
  slider: 155, spinbutton: 156, status: 159, strong: 160, subscript: 185, suggestion: 161, superscript: 186, switch: 163, tab: 164,
  table: 167, tablist: 165, tabpanel: 166, term: 169, textbox: 170, time: 172, timer: 173, toolbar: 176, tooltip: 177, tree: 178,
  treegrid: 179, treeitem: 180,
}
const UNKNOWN = 181
/** For what they do not tell apart by name. */
const [DETAILS, DROPDOWN, DROPDOWN_OPTION, TOGGLE, UNNAMED] = [34, 209, 127, 175, 211]

const isOneOf = (...all) => {
  const some = new Set(all)
  return role => some.has(role)
}
const isField = isOneOf('combobox', 'searchbox', 'spinbutton', 'textbox')
const isRange = isOneOf('meter', 'progressbar', 'scrollbar', 'slider', 'spinbutton')
const maySet = isOneOf('ColorWell', 'Date', 'InputTime', 'scrollbar', 'searchbox', 'slider', 'spinbutton', 'textbox')
const hasChoice = isOneOf('grid', 'listbox', 'tablist', 'tree', 'treegrid')
const mayBeReadOnly = isOneOf('columnheader', 'grid', 'gridcell', 'rowheader', 'textbox', 'treegrid')
const mayBeRequired = isOneOf('columnheader', 'gridcell', 'listbox', 'radiogroup', 'rowheader', 'searchbox', 'spinbutton', 'textbox', 'tree')
const hasLevel = isOneOf('comment', 'heading', 'listitem', 'row', 'treeitem')
/** What stands in these is no name for them. */
const isNamedByOthers = isOneOf('LabelText', 'generic', 'listitem', 'paragraph', 'row')
const hasNoValue = isOneOf('button', 'checkbox', 'file', 'hidden', 'image', 'radio', 'reset', 'submit')
const isFormElement = isOneOf('button', 'fieldset', 'input', 'object', 'output', 'select', 'textarea')

const LIVE = { __proto__: null, alert: 'assertive', log: 'polite', status: 'polite' }
/** Attributes that name other elements. */
const OTHERS = {
  __proto__: null,
  'aria-activedescendant': 'activedescendant',
  'aria-controls': 'controls',
  'aria-describedby': 'describedby',
  'aria-details': 'details',
  'aria-errormessage': 'errormessage',
  'aria-flowto': 'flowto',
  'aria-owns': 'owns',
}
const NONE = new Map()

/* ---- The engine's tree */

/** The engine brings its tree up to date whenever it draws the page. One behind others is hardly ever drawn, so then it does so once more. */
function draw({ document, window }) {
  const { promise, resolve } = Promise.withResolvers()
  const drawNow = () => {
    try {
      const { windowUtils } = window
      windowUtils.advanceTimeAndRefresh(0)
      windowUtils.restoreNormalRefresh()
    } catch {
      // The page has gone meanwhile.
    }
    resolve()
  }
  if (document.hidden) drawNow()
  else {
    // A frame that nobody sees is not drawn either.
    const timer = setTimeout(drawNow, 100)
    window.requestAnimationFrame(() => {
      clearTimeout(timer)
      setTimeout(resolve, 0)
    })
  }
  return promise
}

/** Those documents of this process whose tree somebody has asked for, by the numbers of their windows. */
const asked = new Set()
const DESTROYED = 'inner-window-destroyed'
/** The next page can have another process, and then this one hears nothing of the end. */
const watcher = { observe: number => leaveTree(number.QueryInterface(Ci.nsISupportsPRUint64).data) }

function keepTree(page) {
  if (!asked.size) Services.obs.addObserver(watcher, DESTROYED)
  asked.add(page)
}
/** The engine takes its trees down when the last script lets go of them, and it only finds that out while it cleans up. As long as they are there
 * every change of a page costs more. */
export function leaveTree(page) {
  if (!asked.delete(page) || asked.size) return
  Services.obs.removeObserver(watcher, DESTROYED)
  // Somebody may soon ask for the tree of the next page.
  ChromeUtils.idleDispatch(() => asked.size || Cu.schedulePreciseGC(() => {}), { timeout: 1000 })
}

/** The tree of a document as it is now. It is not there before somebody asks. */
async function grown(half) {
  const { page } = half
  let service
  try {
    service = Cc['@mozilla.org/accessibilityService;1'].getService(Ci.nsIAccessibilityService)
  } catch {
    refuse('Accessibility is turned off')
  }
  keepTree(page)
  try {
    service.getAccessibleFor(half.document)
    await draw(half)
    const root = service.getAccessibleFor(half.document) ?? refuse('Document is not active.')
    // The first time it grows only now.
    if (!root.firstChild) await draw(half)
    return { root, service }
  } finally {
    // When it was left meanwhile, we still held it.
    if (!asked.has(page)) {
      keepTree(page)
      leaveTree(page)
    }
  }
}

/** The insides of the browser's own fields and players belong to nobody. An extension hears what they say, but never gets a node of them. */
const isOfPage = node => Boolean(node) && !node.isNativeAnonymous && !node.containingShadowRoot?.isUAWidget()

/** What has no node of its own has a number below zero, which stays as long as the engine keeps it. */
const strangers = new WeakMap()
let last = 0
function strangerOf(one) {
  if (!strangers.has(one)) strangers.set(one, --last)
  return strangers.get(one)
}

const LIST = 'ol, ul, menu, [role=list]'
/** How deep something lies. For a line of a list that is in how many lists it stands. */
function levelOf({ element, one }, role) {
  if (role === 'listitem' && element) {
    let level = 0
    for (let list = element.closest(LIST); list; list = list.parentElement?.closest(LIST)) level++
    return level || 1
  }
  const level = {}
  one.groupPosition(level, {}, {})
  return level.value
}

/* ---- Its properties, in Chrome's words */

function statesOf(one) {
  const [plain, extra] = [{}, {}]
  one.getState(plain, extra)
  return { has: flag => Boolean(plain.value & flag), hasExtra: flag => Boolean(extra.value & flag) }
}

/** Screen readers speak of news by themselves. */
function sayNews({ attributes, role, say }) {
  const live = attributes.get('aria-live') ?? LIVE[role]
  if (!live || live === 'off') return
  say('live', 'token', live)
  say('atomic', 'boolean', attributes.get('aria-atomic') === 'true' || role === 'alert' || role === 'status')
  say('relevant', 'tokenList', attributes.get('aria-relevant') ?? 'additions text')
}

/** What kind of a field or list it is. */
function sayKind(about) {
  const { attributes, has, hasExtra, role, say } = about
  if (attributes.has('aria-autocomplete')) say('autocomplete', 'token', attributes.get('aria-autocomplete'))
  if (has(state.STATE_HASPOPUP)) say('hasPopup', 'token', /^(dialog|grid|listbox|tree)$/.exec(attributes.get('aria-haspopup'))?.[0] ?? 'menu')
  const level = hasLevel(role) && levelOf(about, role)
  if (level) say('level', 'integer', level)
  if (hasChoice(role)) say('multiselectable', 'boolean', has(state.STATE_MULTISELECTABLE))
  const isUpright = hasExtra(state.EXT_STATE_VERTICAL)
  if (isUpright || hasExtra(state.EXT_STATE_HORIZONTAL) || role === 'slider') say('orientation', 'token', isUpright ? 'vertical' : 'horizontal')
  if (role === 'textbox') say('multiline', 'boolean', hasExtra(state.EXT_STATE_MULTI_LINE))
  const isReadOnly = role === 'textbox' ? has(state.STATE_READONLY) : attributes.get('aria-readonly') === 'true'
  if (mayBeReadOnly(role)) say('readonly', 'boolean', isReadOnly)
  if (mayBeRequired(role)) say('required', 'boolean', has(state.STATE_REQUIRED))
}

function sayRange({ attributes, element, role, say }) {
  if (!isRange(role)) return
  const most = ['meter', 'progress'].includes(element?.localName) ? 1 : 100
  say('valuemin', 'number', Number(element?.min || attributes.get('aria-valuemin') || 0))
  say('valuemax', 'number', Number(element?.max || attributes.get('aria-valuemax') || most))
  say('valuetext', 'string', attributes.get('aria-valuetext') ?? '')
}

/** How it is now. */
function sayState({ has, hasExtra, kind, role, say }) {
  const choice = flag => (has(state.STATE_MIXED) ? 'mixed' : String(has(flag)))
  if (kind === roles.ROLE_TOGGLE_BUTTON) say('pressed', 'tristate', choice(state.STATE_PRESSED))
  else if (has(state.STATE_CHECKABLE)) say('checked', 'tristate', choice(state.STATE_CHECKED))
  if (has(state.STATE_EXPANDED) || has(state.STATE_COLLAPSED)) say('expanded', 'booleanOrUndefined', has(state.STATE_EXPANDED))
  if (has(state.STATE_SELECTABLE)) say('selected', 'booleanOrUndefined', has(state.STATE_SELECTED))
  if (role === 'dialog' || role === 'alertdialog') say('modal', 'boolean', hasExtra(state.EXT_STATE_MODAL))
}

function sayRest({ attributes, element, role, say }) {
  if (attributes.get('aria-busy') === 'true') say('busy', 'boolean', true)
  const url = role === 'link' ? element.href : element.localName === 'img' ? element.currentSrc || element.src : null
  // That of a link in a drawing (SVG) can change while it is shown.
  if (url) say('url', 'string', String(url.baseVal ?? url))
  if (attributes.get('aria-keyshortcuts')) say('keyshortcuts', 'string', attributes.get('aria-keyshortcuts'))
  if (attributes.get('aria-roledescription')) say('roledescription', 'string', attributes.get('aria-roledescription'))
}

/* ---- The whole tree */

/** Says everything about the tree of one document. */
class Speaker {
  /** Each is looked at only once: { one, kind, node, element, attributes, id }. */
  #known = new Map()
  /** Two can stand for the same element, such as a drop-down and its list. Only the first one has its number. */
  #taken = new Set()

  constructor(half, { root, service }) {
    Object.assign(this, { half, root, service })
    const { activeElement, body, documentElement } = half.document
    let focus = activeElement
    for (let inside; (inside = focus && shadowOf(focus)?.activeElement); ) focus = inside
    this.focus = focus && focus !== body && focus !== documentElement ? focus : half.document
  }

  of(one) {
    if (this.#known.has(one)) return this.#known.get(one)
    const { DOMNode, role: kind } = one
    const isOwn = kind !== roles.ROLE_COMBOBOX_LIST && kind !== roles.ROLE_LISTITEM_MARKER && isOfPage(DOMNode) && !this.#taken.has(DOMNode)
    const node = isOwn ? DOMNode : null
    if (node) this.#taken.add(node)
    const element = node?.nodeType === ELEMENT_NODE ? node : null
    const attributes = element?.hasAttributes() ? new Map(element.getAttributeNames().map(name => [name, element.getAttribute(name)])) : NONE
    const about = { one, kind, node, element, attributes, id: String(node ? this.half.numberOf(node) : strangerOf(one)) }
    this.#known.set(one, about)
    return about
  }

  roleOf({ attributes, element, kind, one }) {
    if (one === this.root) return 'RootWebArea'
    if (attributes.get('type') === 'color' && element.localName === 'input') return 'ColorWell'
    const own = (!attributes.has('role') && ELEMENTS[element?.localName]) || KINDS[kind]
    if (own) return own
    const role = one.computedARIARole
    if (role) return role
    const words = this.service.getStringRole(kind)
    return words.startsWith('mathml ') ? `MathML${words.slice(7).replace(/(^| )(\w)/g, (_, gap, letter) => letter.toUpperCase())}` : 'generic'
  }

  #numberOf({ element, kind }, role) {
    if (kind === roles.ROLE_TOGGLE_BUTTON) return TOGGLE
    if (kind === roles.ROLE_COMBOBOX_OPTION) return DROPDOWN_OPTION
    if (kind === roles.ROLE_DETAILS) return DETAILS
    if (role === 'combobox' && element?.localName === 'select') return DROPDOWN
    if (role === 'generic' && ['form', 'section'].includes(element?.localName)) return UNNAMED
    return NUMBERS[role] ?? UNKNOWN
  }

  nameOf({ attributes, one }, role) {
    // Here the engine would say the name of the frame, or the address.
    if (one === this.root) return this.half.document.title
    const isNamed = !isNamedByOthers(role) || ['aria-label', 'aria-labelledby', 'title'].some(name => attributes.has(name))
    return isNamed ? (one.name ?? '') : ''
  }

  /** Where the name comes from. */
  #sourceOf({ attributes, element }, role, name) {
    if (role === 'RootWebArea') return { type: 'relatedElement', nativeSource: 'title' }
    if (!element) return { type: 'contents' }
    if (attributes.has('aria-labelledby')) return { type: 'relatedElement', attribute: 'aria-labelledby' }
    if (attributes.has('aria-label')) return { type: 'attribute', attribute: 'aria-label' }
    if (element.labels?.length) return { type: 'relatedElement', nativeSource: 'label' }
    const attribute = ['alt', 'value', 'placeholder', 'title'].find(one => attributes.get(one)?.trim() === name.trim())
    return attribute ? { type: attribute === 'placeholder' ? 'placeholder' : 'attribute', attribute } : { type: 'contents' }
  }

  #valueOf({ attributes, element, one }, role) {
    if (isRange(role)) {
      const value = Number(element?.value ?? attributes.get('aria-valuenow') ?? NaN)
      return Number.isNaN(value) ? undefined : value
    }
    if (element?.localName === 'input') {
      const { type, value } = element
      if (hasNoValue(type)) return undefined
      // Nobody hears a password, only how long it is.
      return (type === 'password' ? '\u2022'.repeat(value.length) : value) || undefined
    }
    if (role === 'textbox' && element?.isContentEditable) return element.innerText || undefined
    return isField(role) ? one.value || undefined : undefined
  }

  /** The elements that an attribute names, as Chrome mentions them. */
  #mentioned(ids, element) {
    const nodes = ids.split(/\s+/).map(id => id && element.getRootNode().getElementById?.(id))
    return nodes.filter(Boolean).map(node => ({ backendDOMNodeId: this.half.numberOf(node), idref: node.id }))
  }

  /** Chrome names them in this order. */
  #propertiesOf(known, role) {
    const all = []
    const say = (name, type, value, more) => all.push({ name, value: { type, value, ...more } })
    const about = { ...known, ...statesOf(known.one), role, say }
    sayNews(about)
    this.#sayUse(about)
    sayKind(about)
    sayRange(about)
    sayState(about)
    if (known.one === this.root) say('url', 'string', this.half.document.documentURI)
    if (known.element) {
      this.#sayOthers(about)
      sayRest(about)
    }
    return all
  }

  /** Whether somebody can use it, and write in it. */
  #sayUse({ attributes, element, has, one, role, say }) {
    const isRoot = one === this.root
    if (has(state.STATE_UNAVAILABLE)) say('disabled', 'boolean', true)
    if ((element && isFormElement(element.localName)) || attributes.has('aria-invalid')) say('invalid', 'token', String(has(state.STATE_INVALID)))
    if (has(state.STATE_FOCUSABLE) && role !== 'Iframe') say('focusable', 'booleanOrUndefined', true)
    if (isRoot ? this.focus === this.half.document : element && element === this.focus) say('focused', 'booleanOrUndefined', true)
    // The engine says it of a field, but not of the text in it.
    const field = role === 'StaticText' ? one.parent : one
    const isEditable = !isRoot && statesOf(field).hasExtra(state.EXT_STATE_EDITABLE)
    if (isEditable) say('editable', 'token', field.DOMNode?.isContentEditable ? 'richtext' : 'plaintext')
    const isSettable = maySet(role) || (role === 'combobox' && isEditable)
    if (isSettable && !has(state.STATE_READONLY) && !has(state.STATE_UNAVAILABLE)) say('settable', 'booleanOrUndefined', true)
  }

  /** The other elements that belong to it. */
  #sayOthers({ attributes, element, say }) {
    const labels = attributes.has('aria-labelledby')
      ? this.#mentioned(attributes.get('aria-labelledby'), element)
      : Array.from(element.labels ?? [], label => ({ backendDOMNodeId: this.half.numberOf(label), ...(label.id ? { idref: label.id } : {}) }))
    if (labels.length) say('labelledby', 'nodeList', undefined, { relatedNodes: labels })
    for (const [name, value] of attributes) {
      const relatedNodes = OTHERS[name] ? this.#mentioned(value, element) : []
      if (relatedNodes.length) say(OTHERS[name], 'idrefList', value, { relatedNodes })
    }
  }

  /** What stands below one. The document in a frame has a tree of its own, as in Chrome. */
  below({ kind, one }) {
    const all = []
    if (kind === roles.ROLE_INTERNAL_FRAME || kind === roles.ROLE_LISTITEM_MARKER) return all
    for (let child = one.firstChild; child; child = child.nextSibling) all.push(this.of(child))
    return all
  }

  /** Chrome's Accessibility.AXNode for one, and for those in `layers` below it. Each stands before those in it. */
  speak(known, layers = 0, all = []) {
    const { node, one } = known
    const role = this.roleOf(known)
    const name = this.nameOf(known, role)
    const below = this.below(known)
    const about = {
      nodeId: known.id,
      ignored: false,
      role: { type: /^[A-Z]/.test(role) ? 'internalRole' : 'role', value: role },
      chromeRole: { type: 'internalRole', value: this.#numberOf(known, role) },
      name: { type: 'computedString', value: name },
      properties: this.#propertiesOf(known, role),
      childIds: below.map(({ id }) => id),
    }
    if (name) about.name.sources = [{ ...this.#sourceOf(known, role, name), value: { type: 'computedString', value: name } }]
    const { description } = one
    if (description) about.description = { type: 'computedString', value: description }
    const value = this.#valueOf(known, role)
    if (value !== undefined) about.value = { type: typeof value, value }
    if (node) about.backendDOMNodeId = Number(known.id)
    if (one === this.root) about.frameId = frameIdOf(this.half.window.browsingContext)
    else about.parentId = this.of(one.parent).id
    all.push(about)
    if (layers > 0) for (const child of below) this.speak(child, layers - 1, all)
    return all
  }

  /** What stands for a node. Many elements that only hold others have nothing of their own, but those in them have. */
  within(node) {
    const one = node === this.half.document ? this.root : this.service.getAccessibleFor(node)
    return one ? [this.of(one)] : shownIn(node).flatMap(child => this.within(child))
  }
}

/* ---- Answers */

export async function wholeTree(half, depth = -1) {
  const speaker = new Speaker(half, await grown(half))
  return speaker.speak(speaker.of(speaker.root), depth < 0 ? Infinity : depth)
}

export async function rootOfTree(half) {
  const speaker = new Speaker(half, await grown(half))
  return speaker.speak(speaker.of(speaker.root))[0]
}

/** What stands for a node, with those right below it and all around it. */
export async function partOfTree(half, node, withOthers) {
  const speaker = new Speaker(half, await grown(half))
  const standsFor = one => (one === half.document ? speaker.root : speaker.service.getAccessibleFor(one))
  const one = standsFor(node)
  const all = one ? speaker.speak(speaker.of(one), withOthers ? 1 : 0) : [silent(half, node)]
  if (!withOthers) return all
  let around = one === speaker.root ? null : one?.parent
  for (let parent = node; !one && !around; ) {
    parent = parent.flattenedTreeParentNode ?? half.document
    around = standsFor(parent)
  }
  const nearest = around
  for (; around; around = around === speaker.root ? null : around.parent) {
    const [about] = speaker.speak(speaker.of(around))
    // Nobody hears of it, so it is missing among those below.
    if (!one && around === nearest) about.childIds.unshift('0')
    all.push(about)
  }
  return all
}

/** A node of which screen readers hear nothing. */
const silent = (half, node) => ({
  nodeId: '0',
  ignored: true,
  ignoredReasons: [{ name: node.getClientRects?.().length ? 'uninteresting' : 'notRendered', value: { type: 'boolean', value: true } }],
  role: { type: 'role', value: 'none' },
  chromeRole: { type: 'internalRole', value: NUMBERS.none },
  backendDOMNodeId: half.numberOf(node),
})

/** Everything below a node that has this name and this role. */
export async function nodesLike(half, node, { name, role }) {
  const speaker = new Speaker(half, await grown(half))
  const all = []
  const look = known => {
    const its = speaker.roleOf(known)
    if ((role === undefined || role === its) && (name === undefined || name === speaker.nameOf(known, its))) all.push(...speaker.speak(known))
    speaker.below(known).forEach(look)
  }
  speaker.within(node.nodeType === DOCUMENT_FRAGMENT_NODE && node.host ? node.host : node).forEach(look)
  return all
}
