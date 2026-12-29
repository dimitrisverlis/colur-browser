/* The controls on the videos and sounds of pages that bring none of their own, and the small button on every
 * other video that puts it into a window of its own. The engine loads this file in the place of its own
 * (jar.mn) and makes one VideoControlsWidget in a closed tree inside each of them.
 *
 * All that people see follows from what the film says about itself: whatever happens, show() looks at it anew.
 * How much of it fits is decided by film.css alone. Nothing is measured here, so a page with many films stays
 * fast. The engine looks for some parts by name and has to find them: the ids controlBar, clickToPlay and
 * pictureInPictureToggle, and the classes controlsContainer, controlsOverlay and pip-wrapper. */

'use strict'

{
  const WORDS = {
    el: {
      play: 'Έναρξη',
      pause: 'Παύση',
      again: 'Από την αρχή',
      back: '10 δευτερόλεπτα πίσω',
      forward: '10 δευτερόλεπτα μπροστά',
      place: 'Σημείο',
      of: (now, all) => `${now} από ${all}`,
      live: 'Ζωντανά',
      toNow: 'Συνέχεια ζωντανά',
      mute: 'Χωρίς ήχο',
      unmute: 'Με ήχο',
      silent: 'Αυτό το βίντεο δεν έχει ήχο',
      volume: 'Ένταση ήχου',
      subtitles: 'Υπότιτλοι',
      noSubtitles: 'Χωρίς υπότιτλους',
      small: 'Σε μικρό παράθυρο',
      smallHint: 'Σε μικρό παράθυρο που μένει πάντα μπροστά',
      whole: 'Όλη η οθόνη',
      notWhole: 'Μικρότερο',
      slow: 'Η σύνδεση αργεί. Περιμένετε λίγο.',
      away: 'Το βίντεο είναι στο μικρό παράθυρο',
      bringBack: 'Επιστροφή εδώ',
      retry: 'Δοκιμή ξανά',
      sound: 'Ήχος',
      failed: {
        stopped: ['Η φόρτωση σταμάτησε'],
        network: ['Η σύνδεση κόπηκε', 'Δοκιμάστε ξανά και θα συνεχίσει από το ίδιο σημείο.'],
        broken: ['Αυτό το βίντεο είναι χαλασμένο', 'Φταίει το αρχείο του και όχι ο υπολογιστής σας.'],
        unknown: ['Αυτό το βίντεο δεν παίζει εδώ', 'Ίσως δεν υπάρχει πια ή είναι σε μορφή που ο browser δεν αναγνωρίζει.'],
      },
      failedSound: { broken: 'Αυτός ο ήχος είναι χαλασμένος', unknown: 'Αυτός ο ήχος δεν παίζει εδώ' },
    },
    en: {
      play: 'Play',
      pause: 'Pause',
      again: 'From the beginning',
      back: '10 seconds back',
      forward: '10 seconds forward',
      place: 'Position',
      of: (now, all) => `${now} of ${all}`,
      live: 'Live',
      toNow: 'Back to live',
      mute: 'No sound',
      unmute: 'With sound',
      silent: 'This video has no sound',
      volume: 'Volume',
      subtitles: 'Subtitles',
      noSubtitles: 'No subtitles',
      small: 'In a small window',
      smallHint: 'In a small window that stays on top',
      whole: 'Whole screen',
      notWhole: 'Smaller',
      slow: 'The connection is slow. Please wait a little.',
      away: 'The video is in the small window',
      bringBack: 'Bring it back here',
      retry: 'Try again',
      sound: 'Sound',
      failed: {
        stopped: ['Loading was stopped'],
        network: ['The connection was lost', 'Try again and it will go on from the same place.'],
        broken: ['This video is damaged', 'The fault is in its file and not in your computer.'],
        unknown: ['This video does not play here', 'It may be gone, or of a kind that the browser does not know.'],
      },
      failedSound: { broken: 'This sound is damaged', unknown: 'This sound does not play here' },
    },
  }

  /** So long after the last sign of life the bar leaves the picture. Whoever goes from button to button with the
   * keyboard needs more time to see where they are. */
  const REST = 2500
  const KEYS_REST = 10_000
  /** Seconds for one press of an arrow key. The small window has the same (PictureInPictureChild.sys.mjs). */
  const STEP = 10
  const LOUDER = 0.1
  /** Seconds after which a live programme is no longer what is on now. */
  const BEHIND = 8

  const SMALL = 'media.videocontrols.picture-in-picture.'
  const ALL_KEYS = 'media.videocontrols.keyboard-tab-to-all-controls'

  const HAPPENINGS =
    'play pause playing ended waiting stalled seeking seeked progress suspend canplay canplaythrough timeupdate durationchange ' +
    'loadstart loadedmetadata loadeddata emptied error volumechange resize mozvideoonlyseekbegin mozvideoonlyseekcompleted'

  /** The language of the browser. The page is told another one, and could answer whatever it likes. */
  const languageOf = ({ intlUtils }) => (intlUtils.getDisplayNames([], { type: 'language', keys: [] }).locale.startsWith('el') ? 'el' : 'en')

  /** 0:07, 12:30 or 1:05:00 */
  function clock(seconds) {
    const all = Math.max(0, Math.floor(seconds) || 0)
    const two = number => String(number).padStart(2, '0')
    const minutes = Math.floor(all / 60)
    return minutes < 60 ? `${minutes}:${two(all % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(all % 60)}`
  }

  const between = (low, value, high) => Math.min(Math.max(low, value), high)

  /** Only what is new. A screen reader says everything that is written, also when it is the same again. */
  const write = (element, words) => {
    if (element.textContent !== words) element.textContent = words
  }

  const tree = inside => `<div class="film controlsContainer controlsOverlay" role="none" xmlns="http://www.w3.org/1999/xhtml">
    <link rel="stylesheet" href="chrome://custom/content/film.css"/>${inside}</div>`

  const control = id => `<button type="button" id="${id}" class="control"><span class="name" aria-hidden="true"></span></button>`

  const CONTROLS = tree(`
    <div id="stage" role="none"></div>
    <button type="button" id="clickToPlay" tabindex="-1" aria-hidden="true"></button>
    <div id="wait" role="status"><span></span></div>
    <div id="note" hidden="">
      <span id="sign"></span>
      <strong></strong>
      <span id="reason"></span>
      <button type="button" id="answer"></button>
      <button type="button" id="bringBack" class="pip-wrapper"></button>
    </div>
    <div id="controlBar" role="none"><div id="bar" role="none">
      <span id="title"><span></span></span>
      ${control('play')}
      ${control('back')}
      ${control('forward')}
      <span id="position" aria-hidden="true"></span>
      <span id="way">
        <input type="range" id="line" min="0" max="1" step="any" value="0"/>
        <span id="peek" aria-hidden="true"></span>
      </span>
      <span id="length" aria-hidden="true"></span>
      <button type="button" id="live" hidden="" disabled=""></button>
      ${control('mute')}
      <input type="range" id="volume" min="0" max="1" step="0.01"/>
      <button type="button" id="subtitles" class="control" hidden="" aria-haspopup="menu" aria-expanded="false" aria-controls="list"><span class="name" aria-hidden="true"></span></button>
      <button type="button" id="pictureInPictureToggle" class="control pip-wrapper" hidden=""><span class="name" aria-hidden="true"></span></button>
      ${control('whole')}
    </div></div>
    <div id="list" role="menu" hidden=""></div>`)

  const BUTTON_ONLY = tree(`<button type="button" id="pictureInPictureToggle" class="pip-wrapper" hidden=""><span class="hint" aria-hidden="true"></span></button>`)

  const AWAY = tree(`<div id="note" data-why="away"><span id="sign"></span><strong role="status"></strong><button type="button" id="pictureInPictureToggle" class="pip-wrapper"></button></div>`)

  /* ---- What the three kinds have in common */

  class Part {
    constructor({ shadowRoot, prefs }, inside) {
      this.closed = shadowRoot
      this.film = shadowRoot.host
      this.prefs = prefs
      this.document = this.film.ownerDocument
      this.window = this.document.defaultView
      this.words = WORDS[languageOf(this.window)]
      this.over = new this.window.AbortController()
      const { documentElement } = new this.window.DOMParser().parseFromSafeString(inside, 'application/xml')
      shadowRoot.importNodeAndAppendChildAt(shadowRoot, documentElement, true)
      this.root = shadowRoot.firstChild
      this.small = this.part('pictureInPictureToggle')
    }

    part(id) {
      return this.closed.getElementById(id)
    }

    /** Hears it after the page did, and no page can keep it from us. What a page made up does not count. */
    hear(target, names, act, options) {
      const heard = event => event.isTrusted && act(event)
      for (const name of names.split(' ')) target.addEventListener(name, heard, { mozSystemGroup: true, signal: this.over.signal, ...options })
    }

    /** A name for the mouse and for screen readers. */
    call(button, name, hint = name) {
      if (button.title === hint && button.ariaLabel === name) return
      button.title = hint
      button.ariaLabel = name
      const words = button.querySelector('.name')
      if (words) words.textContent = name
    }

    /** Whether this film may have a window of its own. Very short ones are only decoration. */
    get mayLeave() {
      const { film, prefs } = this
      const pref = name => prefs[SMALL + name]
      if (!pref('enabled') || !pref('video-toggle.enabled')) return false
      if (pref('respect-disablePictureInPicture') && film.disablePictureInPicture) return false
      return pref('video-toggle.always-show') ? !isNaN(film.duration) : film.duration >= pref('video-toggle.min-video-secs')
    }

    /** A page may show a film as in a mirror, and our words have to be right all the same. The engine sees to that when
     * the mouse comes, this before. */
    mirror() {
      const { transform, scale } = this.window.getComputedStyle(this.film)
      this.root.toggleAttribute('flipped', transform.startsWith('matrix(-1, 0, 0, 1,') || scale === '-1 1')
    }

    show() {}

    leave() {
      this.over.abort()
      this.root.remove()
    }
  }

  /* ---- A film with controls of the page: only the small button */

  class ButtonOnly extends Part {
    constructor(widget) {
      super(widget, BUTTON_ONLY)
      const { film, small, words } = this
      small.ariaLabel = words.small
      small.querySelector('.hint').textContent = words.small
      this.hear(film, 'loadedmetadata durationchange emptied', () => this.show())
      this.hear(this.document, 'fullscreenchange', () => this.show(), { capture: true })
      this.show()
    }

    show() {
      this.small.hidden = !this.mayLeave || Boolean(this.document.fullscreenElement)
      this.small.setAttribute('position', this.prefs[`${SMALL}video-toggle.position`])
    }
  }

  /* ---- A film with controls of the page, while it plays in the small window. The engine hears the button. */

  class Away extends Part {
    constructor(widget) {
      super(widget, AWAY)
      this.root.toggleAttribute('away', true)
      this.root.querySelector('strong').textContent = this.words.away
      this.small.textContent = this.words.bringBack
      this.mirror()
    }
  }

  /* ---- A film or a sound for which the page asks for controls */

  class Controls extends Part {
    /** The furthest place that was seen. It stands for the length of a film that does not tell its own. */
    #seen = 0
    /** The end of the film as it was told last, how it moves, and that it always will (watchEnd). */
    #end = 0
    #moving = null
    #isEndless = false
    /** When something arrived last, in seconds. */
    #arrived = -Infinity
    /** What the clock showed when a live programme was at its beginning. */
    #began = null
    /** Somebody just moved the mouse, touched the film or pressed a key. */
    #isStirred = false
    #resting
    /** When a finger was here last, in seconds. */
    #touched = -Infinity
    /** While somebody pulls the line: whether the film goes on afterwards. */
    #pulled = null
    /** The engine woke up the pictures of a film that nobody saw for a while. */
    #isWaking = false
    #isStalled = false
    #wasResting = false
    /** The first of several quick presses was on a button. That can be gone a moment later, and then the others land on the film. How quick they have to be
     * is up to the system, and some people have set it very slow. */
    #isOnButton = false

    constructor(widget) {
      super(widget, CONTROLS)
      const { film, root, words } = this
      for (const id of ['stage', 'clickToPlay', 'wait', 'note', 'sign', 'reason', 'answer', 'bringBack', 'controlBar', 'bar', 'title', 'play', 'back', 'forward', 'position', 'way', 'line', 'peek', 'length', 'live', 'mute', 'volume', 'subtitles', 'whole', 'list']) this[id] = this.part(id)
      root.toggleAttribute('audio', film.localName === 'audio')
      this.call(this.back, words.back)
      this.call(this.forward, words.forward)
      this.call(this.subtitles, words.subtitles)
      this.line.ariaLabel = words.place
      this.volume.ariaLabel = this.volume.title = words.volume
      this.live.textContent = words.live
      this.answer.textContent = words.retry
      this.bringBack.textContent = words.bringBack
      this.list.ariaLabel = words.subtitles
      this.wait.firstChild.textContent = words.slow
      if (!this.prefs[ALL_KEYS]) for (const one of root.querySelectorAll('button:not(#whole), input')) one.tabIndex = -1

      this.follow()
      this.show()
      // The page may ask for controls later, or carry the film to another place. Then much has happened already.
      this.showSubtitles()
      if (film.readyState) this.mirror()
    }

    follow() {
      const { film, root, bar, line, list } = this
      this.hear(film, HAPPENINGS, ({ type }) => this.happened(type), { capture: true })
      this.hear(film.textTracks, 'addtrack removetrack change', () => this.showSubtitles())
      this.hear(this.document, 'fullscreenchange', () => {
        this.stir()
        this.show()
      })
      this.hear(film, 'keypress', event => this.key(event), { capture: true })

      const press = (button, act) => this.hear(button, 'click', act)
      press(this.stage, event => {
        if (event.detail < 2) this.#isOnButton = false
        if (!this.#isOnButton) this.pressed(event)
      })
      this.hear(this.stage, 'dblclick', () => this.#isOnButton || this.turnWhole())
      press(this.back, () => this.move(-STEP))
      press(this.forward, () => this.move(STEP))
      press(list, event => this.choose(event))
      // Many people press everything twice. The second press would take back what the first one did.
      const pressOnce = (button, act) =>
        press(button, event => {
          if (event.detail > 1) return
          this.#isOnButton = true
          act(event)
        })
      pressOnce(this.clickToPlay, () => this.turn())
      pressOnce(this.play, () => this.turn())
      pressOnce(this.answer, () => this.again())
      pressOnce(this.live, () => (film.currentTime = Math.min(film.currentTime + this.lateness, this.span[1])))
      pressOnce(this.mute, () => this.turnSound())
      pressOnce(this.subtitles, event => (list.hidden ? this.openList(event) : this.closeList()))
      pressOnce(this.whole, () => this.turnWhole())
      // The page hears nothing of what is pressed in here.
      root.addEventListener('click', event => event.stopPropagation(), { signal: this.over.signal })

      // The engine tells the system group nothing about pointers.
      this.hear(root, 'pointerdown', () => (this.#wasResting = this.controlBar.hidden), { capture: true, mozSystemGroup: false })
      this.hear(root, 'touchstart touchend', () => (this.#touched = this.now), { passive: true })
      this.hear(root, 'mousemove touchstart focusin', () => this.stir(), { passive: true })
      this.hear(root, 'dragstart', event => event.preventDefault())
      // From in here every other part of the controls looks like the film itself.
      const hasLeft = ({ relatedTarget }) => relatedTarget !== film
      this.hear(root, 'mouseout', event => hasLeft(event) && !this.isFinger && this.calm())
      this.hear(list, 'focusout', event => hasLeft(event) && this.closeList())
      this.hear(bar, 'focusin', ({ originalTarget }) => originalTarget !== this.subtitles && this.closeList())
      // After a press with the mouse the keys belong to the film again: space stops it, up and down are its sound.
      for (const one of [bar, this.clickToPlay]) this.hear(one, 'mouseup', () => film.focus({ preventScroll: true }))

      this.hear(line, 'input', () => this.pull())
      this.hear(line, 'change mouseup', () => this.letGo())
      this.hear(this.way, 'mousemove', event => this.lookAt(event))
      this.hear(this.volume, 'input', () => {
        film.volume = this.volume.valueAsNumber
        film.muted = false
      })
    }

    happened(type) {
      if (type === 'loadstart') {
        this.#seen = this.#end = 0
        this.#moving = this.#began = null
        this.#isEndless = false
      }
      if (type === 'loadedmetadata' || type === 'error') this.mirror()
      if (type === 'progress') this.#arrived = this.now
      if (type === 'durationchange') this.watchEnd()
      if (type === 'ended') this.#isEndless = false
      if (type === 'stalled') this.#isStalled = true
      if (/^(loadstart|progress|playing|canplay|emptied)$/.test(type)) this.#isStalled = false
      if (type === 'mozvideoonlyseekbegin') this.#isWaking = true
      if (/^(mozvideoonlyseekcompleted|canplay|loadstart)$/.test(type)) this.#isWaking = false
      // Whoever changes the sound with the keys sees by how much.
      if (type === 'volumechange' && this.film.played.length) this.stir()
      this.show()
    }

    /* ---- What people see */

    /** Why it does not play: 'stopped', 'network', 'broken', 'unknown', or nothing. */
    get failure() {
      const { error, networkState, NETWORK_NO_SOURCE } = this.film
      if (error) return ['unknown', 'stopped', 'network', 'broken'][error.code] ?? 'unknown'
      // Some pages leave the address out until somebody presses. That is no failure.
      const hasSource = this.film.getAttribute('src') || this.film.querySelector(':scope > source')
      return networkState === NETWORK_NO_SOURCE && hasSource ? 'unknown' : null
    }

    get now() {
      return this.window.performance.now() / 1000
    }

    /** After a touch the engine puts the mouse where the finger was, and then back to where it really lies. Neither
     * says anything about what somebody wants. */
    get isFinger() {
      return this.now - this.#touched < REST / 1000 + 0.5
    }

    /** For many radios the engine tells an end that is always just behind the last thing that arrived, and moves on as
     * fast as the time. A file that does not tell its length arrives much faster than it plays, and the end of an
     * ordinary film is only corrected once or twice, by less than a second. */
    watchEnd() {
      const { duration, buffered } = this.film
      const { now } = this
      if (duration < this.#end) this.#moving = null
      if (this.#end && duration > this.#end && this.isArriving && duration - buffered.end(buffered.length - 1) < 2) {
        this.#moving ??= { since: now, from: this.#end, steps: 0 }
        this.#moving.steps++
        const lasted = now - this.#moving.since
        const moved = duration - this.#moving.from
        this.#isEndless ||= lasted > 3 && moved > lasted / 2 && moved < lasted * 3
      }
      this.#end = duration || 0
    }

    get isArriving() {
      const { networkState, NETWORK_LOADING, buffered } = this.film
      return networkState === NETWORK_LOADING && buffered.length > 0 && this.now - this.#arrived < 3
    }

    /** Whether it is known how long the film is. */
    get hasEnd() {
      return Number.isFinite(this.film.duration) && !this.#isEndless && !(this.#moving?.steps > 2 && this.isArriving)
    }

    /** What is on right now: nobody knows when it ends, and only what arrived just now can be seen again. */
    get isLive() {
      const { duration, seekable } = this.film
      return this.#isEndless || (duration === Infinity && !(seekable.length && seekable.end(seekable.length - 1) === Infinity))
    }

    /** So far a live programme is behind what is on now, after a pause or ten seconds back. */
    get lateness() {
      const began = this.now - this.film.currentTime
      this.#began ??= began
      return began - this.#began
    }

    /** From where to where one can go, in seconds. */
    get span() {
      const { duration, seekable } = this.film
      if (this.hasEnd) return [0, duration]
      return this.isLive && seekable.length ? [seekable.start(0), seekable.end(seekable.length - 1)] : [0, this.#seen]
    }

    get isWhole() {
      return this.film.getRootNode().fullscreenElement === this.film
    }

    show() {
      const { film, root, words } = this
      const isKnown = film.readyState >= film.HAVE_METADATA
      const { failure, isWhole } = this
      const isAway = Boolean(film.isCloningElementVisually)
      const isSound = film.localName === 'audio' || (isKnown && !film.videoWidth)
      // While somebody pulls the line, the film is only stopped for a moment.
      const isPaused = (film.paused && !this.#pulled) || film.ended
      const isSilent = isKnown && !isSound && !film.mozHasAudio
      const isMuted = film.muted || !film.volume
      // One that starts by itself needs no large button, unless the browser did not let it.
      const isFresh = film.paused && (film.ended || (!film.played.length && !(film.autoplay && film.readyState < film.HAVE_ENOUGH_DATA)))
      const isStart = isFresh && !isSound && !failure && !isAway && !film.seeking
      const isWaiting =
        !failure &&
        !isStart &&
        (film.seeking || this.#isWaking || (film.networkState === film.NETWORK_LOADING && film.readyState < (isPaused ? film.HAVE_CURRENT_DATA : film.HAVE_FUTURE_DATA)))

      const signs = {
        sound: isSound,
        alone: isSound && this.document.mozSyntheticDocument && this.window === this.window.top,
        failed: failure,
        away: isAway,
        start: isStart,
        paused: isPaused,
        ended: film.ended,
        muted: isMuted,
        silent: isSilent,
        waiting: isWaiting && !(isSound && isPaused),
        slow: this.#isStalled,
        whole: isWhole,
        live: this.isLive,
        fleeting: !film.seekable.length,
      }
      for (const [name, is] of Object.entries(signs)) root.toggleAttribute(name, Boolean(is))

      const turn = film.ended ? words.again : isPaused ? words.play : words.pause
      this.call(this.play, turn)
      this.call(this.clickToPlay, turn)
      this.call(this.mute, isSilent ? words.silent : isMuted ? words.unmute : words.mute)
      this.mute.disabled = isSilent
      this.volume.hidden = isSilent
      this.volume.value = isMuted ? 0 : film.volume
      this.volume.setAttribute('aria-valuetext', `${Math.round(this.volume.valueAsNumber * 100)}%`)
      this.call(this.whole, isWhole ? words.notWhole : words.whole)
      this.whole.hidden = isSound || !this.document.fullscreenEnabled
      this.live.hidden = !signs.live
      this.small.hidden = isSound || !(isAway || (this.mayLeave && !this.document.fullscreenElement))
      this.call(this.small, isAway ? words.bringBack : words.small, isAway ? words.bringBack : words.smallHint)
      this.showNote(failure, { isSound, isAway })
      this.showAlone(signs.alone)
      this.showBar()
    }

    showNote(failure, { isSound, isAway }) {
      const { note, words } = this
      note.hidden = !failure && !isAway
      if (note.hidden) return
      note.dataset.why = failure ?? 'away'
      const [title, reason = ''] = failure ? words.failed[failure] : [words.away]
      const line = note.querySelector('strong')
      line.role = failure ? 'alert' : 'status'
      write(line, (isSound && words.failedSound[failure]) || title)
      write(this.reason, reason)
      this.answer.hidden = !failure
      this.bringBack.hidden = Boolean(failure)
    }

    /** A sound that was opened by itself. The engine has a black page for it, as for a film, and no name. */
    showAlone(isAlone) {
      const { film, title, words } = this
      if (!isAlone || title.title) return
      Object.assign(film.style, { width: 'min(600px, 92%)', height: '170px' })
      Object.assign(this.document.documentElement.style, { colorScheme: 'light dark', backgroundColor: 'light-dark(#f1f5f9, #0c1218)' })
      title.title = title.firstChild.textContent = this.fileName ?? words.sound
    }

    /** What the file is called, or whose it is. What a page made itself has only a number. */
    get fileName() {
      const { protocol, hostname, pathname } = new this.window.URL(this.film.currentSrc)
      if (!/^(https?|file):$/.test(protocol)) return null
      const name = pathname.split('/').at(-1) || hostname
      try {
        return decodeURIComponent(name)
      } catch {
        return name
      }
    }

    /** The bar is there while somebody needs it. Subtitles make room for it. */
    showBar() {
      const { film, root, controlBar: bar, list } = this
      const has = name => root.hasAttribute(name)
      const isComing = film.autoplay && film.readyState < film.HAVE_ENOUGH_DATA
      const stays = has('sound') || (film.paused && !isComing) || !list.hidden || this.#pulled !== null || film.hasAttribute('mozNoDynamicControls')
      const isHidden = has('failed') && !has('sound') ? true : !stays && !this.#isStirred
      if (bar.hidden !== isHidden) {
        bar.hidden = isHidden
        if (isHidden) this.closeList()
        if (this.hasSubtitles) film.updateCueDisplay()
      }
      // Also while nobody sees it: a screen reader reads it any time.
      this.showTime()
    }

    showTime() {
      const { film, line } = this
      this.#seen = Math.max(this.#seen, film.currentTime)
      const [start, end] = this.span
      const now = this.#pulled === null ? film.currentTime : line.valueAsNumber
      line.min = start
      line.max = end > start ? end : start + 1
      line.value = now
      line.style.setProperty('--loaded', `${this.loaded(start, end)}%`)

      const place = clock(now)
      const length = this.hasEnd ? clock(end) : ''
      if (this.position.textContent === place && this.length.textContent === length) return
      write(this.position, place)
      write(this.length, length)
      line.setAttribute('aria-valuetext', length ? this.words.of(place, length) : place)
      this.showLive()
    }

    showLive() {
      const { live, film, words } = this
      if (live.hidden || film.paused) return
      // A camera or a call can only be seen now, also after a pause.
      const isBehind = film.seekable.length > 0 && this.lateness > BEHIND
      live.disabled = !isBehind
      live.toggleAttribute('behind', isBehind)
      write(live, isBehind ? words.toNow : words.live)
    }

    /** How much of the line has arrived, from the place where the film is. */
    loaded(start, end) {
      const { buffered, currentTime } = this.film
      for (let at = 0; at < buffered.length; at++) {
        if (currentTime >= buffered.start(at) - 0.1 && currentTime <= buffered.end(at)) return between(0, ((buffered.end(at) - start) / (end - start || 1)) * 100, 100)
      }
      return 0
    }

    /* ---- When the bar comes and goes */

    stir() {
      const { window, bar, list } = this
      window.clearTimeout(this.#resting)
      this.#resting = window.setTimeout(
        () => {
          // Somebody reads the list, or the mouse lies on the bar. "div:hover", because in old pages a mere ":hover"
          // means only links.
          if (!list.hidden || (!this.isFinger && bar.matches('div:hover'))) this.stir()
          else this.calm()
        },
        bar.querySelector(':focus-visible') ? KEYS_REST : REST,
      )
      if (this.#isStirred) return
      this.#isStirred = true
      this.root.removeAttribute('resting')
      this.show()
    }

    calm() {
      this.window.clearTimeout(this.#resting)
      this.#isStirred = false
      this.root.toggleAttribute('resting', !this.film.paused)
      this.closeList()
      this.show()
    }

    /* ---- What people do */

    pressed({ button, pointerType }) {
      if (button) return
      if (!this.list.hidden) this.closeList()
      // The first touch only brings the bar. A finger cannot point at the film without pressing it.
      else if (pointerType !== 'touch' || !this.#wasResting) this.turn()
    }

    turn() {
      const { film } = this
      if (this.failure) this.again()
      else if (film.paused || film.ended) this.start()
      else film.pause()
    }

    start() {
      // If it cannot start, the film says so itself.
      this.film.play().catch(() => {})
    }

    /** Asks for the film once more, and goes on where it stopped. */
    again() {
      const { film } = this
      const { currentTime } = film
      film.load()
      if (currentTime && !this.isLive) film.addEventListener('loadedmetadata', () => (film.currentTime = currentTime), { once: true, signal: this.over.signal })
      this.start()
    }

    /** To another place, some seconds away from this one. */
    move(seconds) {
      const { film, isLive } = this
      const [start, end] = this.span
      film.currentTime = between(isLive ? start : 0, film.currentTime + seconds, isLive || this.hasEnd ? end : Infinity)
    }

    pull() {
      const { film, line } = this
      if (this.#pulled === null) {
        this.#pulled = !film.paused
        film.pause()
      }
      film.currentTime = line.valueAsNumber
      this.showTime()
    }

    letGo() {
      if (this.#pulled === null) return
      const goesOn = this.#pulled
      this.#pulled = null
      if (goesOn) this.start()
    }

    /** The time under the mouse, before anything is pressed. */
    lookAt({ clientX }) {
      const { line, peek } = this
      const { left, width } = line.getBoundingClientRect()
      const [start, end] = this.span
      const part = between(0, (clientX - left) / width, 1)
      peek.hidden = !(end > start)
      peek.textContent = clock(start + part * (end - start))
      peek.style.left = `${part * 100}%`
    }

    turnSound() {
      const { film } = this
      film.muted = !(film.muted || !film.volume)
      if (!film.volume) film.volume = 0.5
    }

    louder(by) {
      const { film } = this
      // In whole steps, because ten times a tenth is a little less than one.
      film.volume = between(0, Math.round((film.volume + by) * 100) / 100, 1)
      film.muted = false
    }

    turnWhole() {
      if (this.root.hasAttribute('sound')) return
      if (this.isWhole) this.document.exitFullscreen()
      else this.film.requestFullscreen().catch(() => {})
    }

    /* ---- Subtitles */

    get tracks() {
      return Array.from(this.film.textTracks).filter(({ kind }) => kind === 'subtitles' || kind === 'captions')
    }

    get hasSubtitles() {
      return this.tracks.some(({ mode }) => mode === 'showing')
    }

    showSubtitles() {
      this.subtitles.hidden = !this.tracks.length
      this.subtitles.toggleAttribute('chosen', this.hasSubtitles)
      if (!this.list.hidden) this.fillList()
    }

    /** What a track is called. Many pages give only the code of its language. */
    nameOf({ label, language }, at) {
      if (label.trim()) return label
      try {
        const [name] = this.window.intlUtils.getDisplayNames([], { type: 'language', keys: [language] }).values
        if (name && name !== language) return name[0].toLocaleUpperCase() + name.slice(1)
      } catch {}
      return language || `${this.words.subtitles} ${at + 1}`
    }

    fillList() {
      const { list, tracks } = this
      const showing = tracks.findIndex(({ mode }) => mode === 'showing')
      const names = [this.words.noSubtitles, ...tracks.map((track, at) => this.nameOf(track, at))]
      while (list.children.length > names.length) list.lastChild.remove()
      names.forEach((name, at) => {
        const line = list.children[at] ?? this.closed.createElementAndAppendChildAt(list, 'button')
        line.type = 'button'
        line.setAttribute('role', 'menuitemradio')
        line.setAttribute('aria-checked', String(at === showing + 1))
        line.textContent = name
      })
    }

    choose({ originalTarget: line, detail }) {
      if (line === this.list) return
      const chosen = [...this.list.children].indexOf(line) - 1
      this.tracks.forEach((track, at) => (track.mode = at === chosen ? 'showing' : 'disabled'))
      this.closeList()
      if (detail) this.film.focus({ preventScroll: true })
      else this.subtitles.focus()
    }

    openList({ detail }) {
      const { list } = this
      this.fillList()
      list.hidden = false
      this.subtitles.setAttribute('aria-expanded', 'true')
      // A press with the keyboard has no count.
      list.querySelector('[aria-checked="true"]').focus({ focusVisible: !detail })
      this.showBar()
    }

    closeList() {
      if (this.list.hidden) return
      this.list.hidden = true
      this.subtitles.setAttribute('aria-expanded', 'false')
      this.showBar()
    }

    /* ---- Keys */

    key(event) {
      const { film, line, list } = this
      const { key, altKey, shiftKey, ctrlKey, metaKey, originalTarget: at } = event
      const isMac = this.window.navigator.platform.startsWith('Mac')
      const [isLarge, isOther] = isMac ? [metaKey, ctrlKey] : [ctrlKey, metaKey]
      if (altKey || (shiftKey && key !== 'Tab') || isOther) return
      const isLine = at.parentNode === list
      const [start, end] = this.span
      const act = isLarge
        ? {
            ArrowDown: () => (film.muted = true),
            ArrowUp: () => (film.muted = false),
            ArrowLeft: () => this.move((start - end) / 10),
            ArrowRight: () => this.move((end - start) / 10),
          }[key]
        : isLine
          ? {
              ArrowDown: () => (at.nextSibling ?? list.firstChild).focus(),
              ArrowUp: () => (at.previousSibling ?? list.lastChild).focus(),
              Home: () => list.firstChild.focus(),
              End: () => list.lastChild.focus(),
              Escape: () => this.subtitles.focus(),
              // On to what comes after the button of this list.
              Tab: () => this.subtitles.focus(),
            }[key]
          : {
              ' ': () => this.turn(),
              ArrowDown: () => (at === line ? this.move(-STEP) : this.louder(-LOUDER)),
              ArrowUp: () => (at === line ? this.move(STEP) : this.louder(LOUDER)),
              ArrowLeft: () => (at === this.volume ? this.louder(-LOUDER) : this.move(-STEP)),
              ArrowRight: () => (at === this.volume ? this.louder(LOUDER) : this.move(STEP)),
              Home: () => (film.currentTime = start),
              End: () => (film.currentTime = end),
            }[key]
      this.stir()
      // A button that has the keyboard is what space presses.
      if (!act || (key === ' ' && at.localName === 'button')) return
      act()
      if (isLine && /Escape|Tab/.test(key)) this.closeList()
      // Otherwise the page would move too.
      if (key !== 'Tab') event.preventDefault()
    }

    leave() {
      this.window.clearTimeout(this.#resting)
      super.leave()
    }
  }

  /* ---- What the engine asks for */

  this.VideoControlsWidget = class {
    constructor(shadowRoot, prefs) {
      this.shadowRoot = shadowRoot
      this.prefs = prefs
    }

    onsetup() {
      const { host: film, ownerDocument } = this.shadowRoot
      const isWeb = /^https?:/.test(ownerDocument.documentURI)
      const Kind = film.controls ? Controls : film.isCloningElementVisually ? Away : isWeb && film.localName === 'video' ? ButtonOnly : null
      if (this.part?.constructor === Kind) {
        this.part?.mirror()
        this.part?.show()
        return
      }
      this.part?.leave()
      this.part = Kind && new Kind(this)
    }

    onchange() {
      this.onsetup()
    }

    onPrefChange(name, value) {
      this.prefs[name] = value
      this.part?.show()
    }

    teardown() {
      this.part?.leave()
      this.part = null
    }
  }
}
