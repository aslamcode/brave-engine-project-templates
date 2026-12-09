// The way into the game: the intro, the title, the main menu, the settings, the saves and the licences, and the two entries the pause menu gets (Settings, Quit to main menu). The game side is the `GameFlow` service
// (assets/services/game-flow.service.ts): its `state` is read once and `onChange` keeps it fresh (a Signal delivers changes, not state); the page draws it and sends the player's choices back. The intro is PLAYED here, with
// timers, and the page says when it is over. A plain script loaded after hud.js and menu-choice.js: the helpers of hud.js (`el`, `tr`, `word`, `say`, `T`, `S`, `I`, `pause`, `redraw`, `redrawControls`) are the page's own.
(function () {
  var flow = BraveUiBridge.remote('GameFlow');
  var sounds = BraveUiBridge.remote('UiSounds');
  var graphics = BraveUiBridge.remote('GraphicsSettings');
  var saveGame = BraveUiBridge.remote('SaveGame');
  var gameInfo = BraveUiBridge.remote('GameInfo');
  var credits = BraveUiBridge.remote('Credits');
  var CONFIRM_MS = 3000, FADE_MS = 700;

  var root = el('flow'), prefs = el('prefs'), scroller = el('prefsScroll'), grid = el('grid'), licencesScroll = el('licencesScroll');
  var pointerAt = 0, last = null, introTimers = [], introRunning = false, art = null, shownControls = false, states = { pause: null, graphics: null };

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function percent(v) { return Math.round(v * 100) + '%'; }
  function flag(on) { return on ? '1' : '0'; }
  function isOne(value) { return value === '1'; }
  function itemsOf(container) { return Array.prototype.slice.call(container.querySelectorAll('[data-item]')); }

  //#region The project's name, version and pictures

  // The title is the `GameFlowConfig`'s (in state); the version, the copyright and which pictures exist are told by the `GameInfo` service; a picture is drawn only when its file is in `ui/art/`, so the page never asks for one that is not there.
  var infoRead = false;
  function loadInfo() {
    gameInfo.read().then(function (about) {
      art = (about && about.art) || { studioLogo: false, titleLogo: false, background: false };
      el('version').textContent = about && about.version ? 'v' + about.version : '';
      el('copyright').textContent = (about && about.copyright) || '';
      usePicture(el('studioLogo'), art.studioLogo);
      usePicture(el('titleLogo'), art.titleLogo, el('titleName'));
      usePicture(el('picture'), art.background);
      if (last) render(last);
    }).catch(function () { art = { studioLogo: false, titleLogo: false, background: false }; if (last) render(last); });
  }
  function usePicture(image, present, words) {
    if (!present) return;
    image.src = image.getAttribute('data-src');
    image.hidden = false;
    if (words) words.hidden = true;
  }

  //#endregion

  //#region The intro

  function later(ms, run) { introTimers.push(setTimeout(run, ms)); }

  // The intro: black, the studio logo fades in, stays, fades out, and the title begins. With no logo file there is no beat to play: the title is at once.
  function startIntro(state) {
    if (introRunning || !art) return;
    introRunning = true;
    var studio = el('intro'), black = state.introBlackSeconds * 1000, logo = state.introLogoSeconds * 1000;
    if (!art.studioLogo || logo <= 0) { flow.introDone(); return; }
    later(black, function () { studio.classList.add('-show'); });
    later(black + FADE_MS + logo, function () { studio.classList.remove('-show'); });
    later(black + FADE_MS + logo + FADE_MS, function () { flow.introDone(); });
  }

  function stopIntro() {
    if (!introRunning) return;
    introRunning = false;
    introTimers.forEach(clearTimeout);
    introTimers = [];
    el('intro').classList.remove('-show');
  }

  //#endregion

  //#region Rendering the flow

  // The page is `-pending` from its first paint (the HUD is not seen) and stops being so when the service says the game has started. If the service never answers the HUD is let out after a while: a page with no HUD for
  // ever would look broken.
  var answered = false;
  setTimeout(function () { if (!answered) document.body.classList.remove('-pending'); }, 5000);

  function render(state) {
    answered = true;
    if (el('titleName').textContent !== state.title) el('titleName').textContent = state.title;
    if (state.started && !infoRead) { infoRead = true; loadInfo(); }
    document.body.classList.toggle('-pending', !state.started);
    // With no player in the scenes that are on (no scene open, a scene that is only a camera) there is no game: nothing of it is seen, and the HUD comes in by itself when a level with a player does.
    document.body.classList.toggle('-empty', !state.hasPlayer);
    if (state.enterHoldSeconds !== undefined) {
      root.style.setProperty('--enter-hold', state.enterHoldSeconds + 's');
      root.style.setProperty('--enter-lift', state.enterLiftSeconds + 's');
    }
    if (last && (last.phase !== state.phase || last.screen !== state.screen || last.pauseSettings !== state.pauseSettings) && window.menuChoice) menuChoice.close();
    var before = last;
    last = state;

    var phase = state.phase, inPause = state.pauseSettings, active = phase !== 'playing';
    // The HUD is hidden over the flow, but not while the screen lifts off a game that has begun: it is there under the curtain.
    document.body.classList.toggle('-flow', active && phase !== 'entering');
    document.body.classList.toggle('-pause-settings', inPause);
    root.setAttribute('data-phase', phase);
    root.setAttribute('data-screen', state.screen);
    root.classList.toggle('-open', active || inPause);
    root.setAttribute('aria-hidden', active || inPause ? 'false' : 'true');
    el('toMainMenu').hidden = !state.canReturn;
    if (phase === 'intro') startIntro(state); else stopIntro();

    var inMenu = phase === 'menu' || inPause;
    el('home').classList.toggle('-menu', phase === 'menu' && state.screen === 'main');
    prefs.classList.toggle('-show', inMenu && state.screen === 'settings');
    el('savedGames').classList.toggle('-show', phase === 'menu' && state.screen === 'saves');
    el('licences').classList.toggle('-show', phase === 'menu' && state.screen === 'licenses');
    if (phase === 'menu' && state.screen === 'saves') drawSaves(state);
    if (phase === 'menu' && state.screen === 'licenses') scrollLicences(state, before);

    // While a level loads or the screen lifts, the rows stay as they were (the service has none to give then): nothing is hidden or moved under the dimmed screen.
    if (phase !== 'loading' && phase !== 'entering') {
      var ids = {}, enabled = {};
      state.items.forEach(function (item) { ids[item.id] = true; enabled[item.id] = item.enabled; });
      var focused = state.items[state.focus] ? state.items[state.focus].id : '';
      itemsOf(root).forEach(function (node) {
        var id = node.getAttribute('data-item');
        if (node.hasAttribute('data-keep')) return;
        if (id.indexOf('graphics:') === 0 || id.indexOf('save:') === 0 || id.indexOf('delete:') === 0) node.hidden = !ids[id];
        else if (node.classList.contains('entry')) node.hidden = !ids[id];
        node.classList.toggle('-disabled', !!ids[id] && !enabled[id]);
        node.classList.toggle('-focus', inMenu && id === focused);
      });
      peekFocus(focused);
    }
    // The corner link of the licences is the main menu's last stop, and is there only on its main page.
    var licences = root.querySelector('.corner__link');
    licences.hidden = !(phase === 'menu' && state.screen === 'main');
    var quit = root.querySelector('.entry[data-item="quit"]');
    quit.classList.toggle('-confirm', state.confirming === 'quit');
    quit.textContent = state.confirming === 'quit' ? word('menu.confirm', 'Click again to confirm') : word('menu.main.quit', 'Quit');
    // A Restore defaults asks twice as well.
    Array.prototype.forEach.call(prefs.querySelectorAll('[data-item^="reset:"]'), function (button) {
      var asked = state.confirming === button.getAttribute('data-item');
      button.classList.toggle('-confirm', asked);
      button.textContent = asked ? word('menu.confirm', 'Click again to confirm') : word('menu.restoreDefaults', 'Restore defaults');
    });
    root.querySelector('.entry[data-item="continue"]').title = state.canContinue ? '' : word('menu.main.noSave', 'No save yet');

    if (inMenu) syncSettings(state);
    el('note').textContent = state.message ? word(state.message, state.message) : '';
    renderHint();
    renderValues();

    // The Controls screen is the pause menu's panel (hud.js draws it): it is opened over the settings, and closed, here.
    if (state.controls !== shownControls) {
      shownControls = state.controls;
      document.body.classList.toggle('-flow-controls', state.controls);
      if (state.controls) el('controlsOpen').click();
      else if (el('menu').classList.contains('-controls')) el('controlsBack').click();
    }
  }

  function renderHint() {
    var inMenu = last && (last.phase === 'menu' || last.pauseSettings);
    var item = inMenu && last.items[last.focus] ? last.items[last.focus].id : '';
    var keys = !inMenu ? '' : I.device === 'gamepad' ? say('menu.main.hintPad', 'D-pad to move, A to choose, B to go back') : last.screen === 'saves' ? say('menu.main.hintSaves', 'Arrows to move, Enter to choose, hold Enter on the bin to delete') : say('menu.main.hintKeys', 'Arrows to move, Enter to choose, Esc to go back');
    el('hint').textContent = item.indexOf('delete:') === 0 ? word('saves.holdToDelete', 'Hold to delete') + ' · ' + keys : keys;
  }
  redrawControls.push(renderHint);

  //#endregion

  //#region The settings

  // Every slider: the field of `PauseMenu.state` it shows, the call that changes it and how the value is written.
  var sliders = [
    { input: 'optVolume', value: 'optVolumeValue', field: 'volume', set: 'setVolume', show: percent },
    { input: 'optMusicVolume', value: 'optMusicVolumeValue', field: 'musicVolume', set: 'setMusicVolume', show: percent },
    { input: 'optFxVolume', value: 'optFxVolumeValue', field: 'fxVolume', set: 'setFxVolume', show: percent },
    { input: 'optVoiceVolume', value: 'optVoiceVolumeValue', field: 'voiceVolume', set: 'setVoiceVolume', show: percent },
    { input: 'optFieldOfView', value: 'optFieldOfViewValue', field: 'fieldOfView', set: 'setFieldOfView', show: function (v) { return Math.round(v) + '°'; } },
    { input: 'optSensitivity', value: 'optSensitivityValue', field: 'sensitivity', set: 'setSensitivity', show: function (v) { return Number(v).toFixed(2) + 'x'; } }
  ];
  // The choices of `PauseMenu.state`: the field each shows, the call that changes it, and the conversion between the list's values and the field's.
  var choices = [
    { input: 'optDisplay', field: 'fullscreen', set: 'setFullscreen', value: flag, read: isOne },
    { input: 'optInvertY', field: 'invertY', set: 'setInvertY', value: flag, read: isOne },
    { input: 'optSubtitleSize', field: 'subtitleSize', set: 'setSubtitleSize', value: String, read: Number }
  ];

  sliders.forEach(function (row) {
    var input = el(row.input);
    input.addEventListener('input', function () {
      pause[row.set](Number(input.value));
      el(row.value).textContent = row.show(input.value);
    });
  });
  choices.forEach(function (choice) {
    el(choice.input).addEventListener('change', function () { pause[choice.set](choice.read(el(choice.input).value)); });
  });
  el('optSubtitles').addEventListener('change', function () { pause.setSubtitles(isOne(el('optSubtitles').value)); });
  // A sample line follows the size the pointer or the arrows are on in the list, before it is chosen.
  el('optSubtitleSize').addEventListener('choice-highlight', function (event) { previewSize(event.detail.value); });
  function previewSize(value) {
    Array.prototype.forEach.call(document.querySelectorAll('.sample'), function (sample) {
      if (value) sample.style.setProperty('--subtitle-scale', value); else sample.style.removeProperty('--subtitle-scale');
    });
  }

  var languageSelect = el('optLanguage'), drawnLanguages = '';
  function renderLanguages() {
    var languages = T.languages || [], signature = JSON.stringify(languages);
    if (signature !== drawnLanguages) {
      drawnLanguages = signature;
      languageSelect.textContent = '';
      languages.forEach(function (language) {
        var option = document.createElement('option');
        option.value = language.code;
        option.textContent = language.name;
        languageSelect.appendChild(option);
      });
    }
    languageSelect.value = T.language;
    // A project with a single language has nothing to choose: the row is not there.
    languageSelect.closest('.line').hidden = languages.length < 2;
  }
  languageSelect.addEventListener('change', function () { pause.setLanguage(languageSelect.value); });

  // The graphics the project lets the player change (`GraphicsSettings.state.options`, Project Settings > Player Graphics): a row for each, written here. None is written in index.html. The words are the language files'
  // (the `playerGraphics.*` keys), their English when there are none; a row's tip is `playerGraphics.tip.<name>`, when there is one.
  var drawnGraphics = '';
  function graphicsOptions() { return (states.graphics && states.graphics.options) || []; }
  function isToggle(option) { return ((states.graphics && states.graphics.toggles) || []).indexOf(option.id) >= 0; }

  function buildGraphics() {
    var options = graphicsOptions(), signature = options.map(function (option) { return option.id + (isToggle(option) ? '!' : ''); }).join();
    if (signature === drawnGraphics) return false;
    drawnGraphics = signature;
    if (window.menuChoice) menuChoice.close();
    var box = el('graphicsRows');
    box.textContent = '';
    options.forEach(function (option) {
      var row = make('div', 'line');
      row.setAttribute('data-item', 'graphics:' + option.id);
      var select = document.createElement('select');
      select.id = 'optGraphics-' + option.id;
      select.setAttribute('data-choice', isToggle(option) ? 'segmented' : 'list');
      select.addEventListener('change', function () { chooseGraphics(option.id, select.value); });
      var control = make('span', 'line__control');
      control.appendChild(select);
      row.appendChild(make('span', 'line__label', ''));
      row.appendChild(control);
      box.appendChild(row);
      menuChoice.enhance(select);
    });
    return true;
  }

  function valueText(option, item) {
    var text = item.labelKey ? word(item.labelKey, item.label) : item.label;
    // Below 100% the picture is brought up to the screen by upscaling, and the value says so.
    return option.id === 'renderScale' && item.value < 0.995 ? text + ' · FSR' : text;
  }

  // The words of every row in the language in use, the values its list has now and the one in force.
  function fillGraphics() {
    graphicsOptions().forEach(function (option) {
      var select = el('optGraphics-' + option.id);
      if (!select) return;
      var row = select.closest('.line');
      row.querySelector('.line__label').textContent = word(option.labelKey, option.label);
      row.title = word(option.labelKey.replace('playerGraphics.', 'playerGraphics.tip.'), '');
      var texts = option.values.map(function (item) { return valueText(option, item); });
      var signature = JSON.stringify([option.values.map(function (item) { return item.value; }), texts]);
      if (select.getAttribute('data-values') !== signature) {
        select.setAttribute('data-values', signature);
        select.textContent = '';
        option.values.forEach(function (item, index) {
          var node = make('option', '', texts[index]);
          node.value = String(item.value);
          select.appendChild(node);
        });
      }
      if (select.value !== String(option.value)) select.value = String(option.value);
    });
  }

  // A list's value is the text of one of the option's values: the game is given the value itself (on/off, a number, a word).
  function chooseGraphics(id, text) {
    graphicsOptions().forEach(function (option) {
      if (option.id !== id) return;
      option.values.forEach(function (item) { if (String(item.value) === text) graphics.set(id, item.value); });
    });
  }

  function renderValues() {
    var menu = states.pause;
    if (menu) {
      sliders.forEach(function (row) {
        var input = el(row.input);
        if (document.activeElement !== input) input.value = menu[row.field];
        el(row.value).textContent = row.show(menu[row.field]);
      });
      choices.forEach(function (choice) { var list = el(choice.input), value = choice.value(menu[choice.field]); if (list.value !== value) list.value = value; });
      languageSelect.disabled = !!menu.languageBusy;
      // The editor's Play: the window is the editor's, and the row says so.
      var locked = !menu.canChooseDisplay;
      if (el('optDisplay').disabled !== locked) el('optDisplay').disabled = locked;
      el('displayNote').hidden = !locked;
      document.documentElement.style.setProperty('--subtitle-scale', menu.subtitleSize);
    }
    fillGraphics();
    el('optSubtitles').value = flag(!!S.enabled);
    if (languageSelect.value !== T.language) languageSelect.value = T.language;
  }
  pause.state().then(function (state) { states.pause = state; renderValues(); });
  pause.onChange.on(function (state) { states.pause = state; renderValues(); }, { sampleEvery: 0 });
  // `PauseMenu.setSubtitles()` changes the engine's `Subtitles.enabled` and pushes no state of its own: the toggle follows the engine's signal.
  S.onChange.on(function () { el('optSubtitles').value = flag(!!S.enabled); }, { sampleEvery: 0 });
  graphics.state().then(showGraphics);
  graphics.onChange.on(showGraphics, { sampleEvery: 0 });
  function showGraphics(state) {
    states.graphics = state;
    if (buildGraphics() && last) render(last);
    renderValues();
  }

  // The settings are one column that scrolls: the index at the left goes to a section, the one in view is marked, and the row that gets the keyboard or the pad is brought into view.
  var jumps = Array.prototype.slice.call(prefs.querySelectorAll('[data-jump]')), shownScreen = '', shownFocus = '';
  function groups() { return Array.prototype.slice.call(scroller.querySelectorAll('.group')); }
  // A section the player chose (a click on the index, a row the keyboard or the pad reached) stays the marked one: the page may stop where the chosen heading cannot reach the top, and the rule below would mark another. Only a scroll the player makes frees it, never the smooth scroll the jump itself causes.
  var pinned = '';
  function pin(group) { pinned = group; markJump(); }
  function unpin() { if (!pinned) return; pinned = ''; markJump(); }
  function markJump() {
    var list = groups(), top = scroller.scrollTop + 80, current = list.length ? list[0].getAttribute('data-group') : '';
    list.forEach(function (group) { if (group.offsetTop <= top) current = group.getAttribute('data-group'); });
    if (list.length && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) current = list[list.length - 1].getAttribute('data-group');
    if (pinned) current = pinned;
    jumps.forEach(function (jump) { jump.classList.toggle('-current', jump.getAttribute('data-jump') === current); });
  }
  jumps.forEach(function (jump) {
    jump.addEventListener('click', function () {
      var group = scroller.querySelector('.group[data-group="' + jump.getAttribute('data-jump') + '"]');
      if (group) scroller.scrollTo({ top: group.offsetTop - 24, behavior: 'smooth' });
      pin(jump.getAttribute('data-jump'));
    });
  });
  scroller.addEventListener('wheel', unpin, { passive: true });
  scroller.addEventListener('touchmove', unpin, { passive: true });
  scroller.addEventListener('pointerdown', function (event) { if (event.target === scroller) unpin(); });
  document.addEventListener('keydown', function (event) {
    if (['PageUp', 'PageDown', 'Home', 'End', 'Space', 'ArrowUp', 'ArrowDown'].indexOf(event.code) >= 0 && document.activeElement === document.body) unpin();
  });
  scroller.addEventListener('scroll', markJump);
  scroller.addEventListener('scrollend', markJump);
  window.addEventListener('resize', markJump);
  function syncSettings(state) {
    if (state.screen !== shownScreen) {
      shownScreen = state.screen;
      if (state.screen === 'settings') { pinned = ''; scroller.style.scrollBehavior = 'auto'; scroller.scrollTop = 0; scroller.style.scrollBehavior = ''; markJump(); }
    }
    var focused = state.screen === 'settings' && state.items[state.focus] ? state.items[state.focus].id : '';
    // A focus the pointer gave does not scroll: the rows would slide under a pointer that rests and hand the focus to the next one.
    if (focused && focused !== shownFocus && Date.now() - pointerAt > 600) {
      var row = scroller.querySelector('[data-item="' + focused + '"]');
      var seen = focused === 'subtitle-size' ? scroller.querySelector('.sample') : row;
      if (seen && seen.scrollIntoView) seen.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (focused && focused !== shownFocus && Date.now() - pointerAt > 600) {
      var section = scroller.querySelector('[data-item="' + focused + '"]');
      var owner = section && section.closest('.group');
      if (owner) pin(owner.getAttribute('data-group'));
    }
    shownFocus = focused;
    setTimeout(markJump, 450);
  }

  // A list that is open belongs to the screen it was opened on; while it is open the pad and the arrows are its own, and the service leaves the rows alone.
  document.addEventListener('choice-open', function (event) {
    if (!event.detail.open) previewSize('');
    flow.openList(event.detail.open);
  });
  // Enter or the pad's A on a row that is a list: the service asks the page to open it.
  flow.onListRequest.on(function (request) {
    var select = root.querySelector('[data-item="' + request.id + '"] select');
    if (!select || !menuChoice.open(select)) flow.openList(false);
  }, { sampleEvery: 0 });
  // The steps the pad and the keys the game hears make while a list is open (`MenuInput`): the list moves, chooses and closes.
  BraveUiBridge.remote('MenuInput').onStep.on(function (message) {
    if (!menuChoice.isOpen()) return;
    var step = message.step;
    if (step === 'up' || step === 'down') { menuChoice.move(step === 'down' ? 1 : -1); sounds.play('move'); } else if (step === 'confirm') menuChoice.choose(); else if (step === 'back' || step === 'start') { menuChoice.close(); sounds.play('back'); }
  }, { sampleEvery: 0 });

  // The sounds of what the pointer does on the settings itself (the service says the rows' own).
  prefs.addEventListener('input', function (event) { if (event.target.type === 'range') sounds.play('slider'); });
  prefs.addEventListener('change', function (event) { if (event.target.tagName === 'SELECT') sounds.play('confirm'); });
  prefs.addEventListener('click', function (event) { if (event.target.closest('.pick, .prefs__jump')) sounds.play('confirm'); });

  redraw.push(function () { renderLanguages(); fillGraphics(); if (last) render(last); });
  renderLanguages();
  Array.prototype.forEach.call(prefs.querySelectorAll('select[data-choice]'), function (select) { if (!select.previousElementSibling || !/choice|pick/.test(select.previousElementSibling.className)) menuChoice.enhance(select); });

  //#endregion

  //#region The saves

  // A card for each save: the `GameFlow` service gives one row for each (`save:<slot>`, the newest first, with its delete button `delete:<slot>`) and the `SaveGame` service says what each holds (its name, when it was
  // saved, the health, the campaign) and has its picture. Built again only when what they show changes, so that a state sent again does not take a card from under the pointer.
  var savedState = null, drawnSaves = '', pictures = {}, pressed = null;
  var NO_PICTURE = '<svg class="card__none" viewBox="0 0 32 18" aria-hidden="true"><path d="M8.5 13.5 13 8l3.6 3.8 2.6-2.6 4.3 4.3z"/><circle cx="20.5" cy="5.6" r="1.5"/></svg>';
  var BIN = '<svg class="card__bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9.5 7V4.8h5V7M7 7l.9 12.2h8.2L17 7M10.4 10.4v5.8M13.6 10.4v5.8"/></svg><svg class="card__ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16.5" pathLength="100"/></svg>';

  function savesById() {
    var saves = {};
    ((savedState && savedState.saved) || []).forEach(function (save) { saves[save.id] = save; });
    return saves;
  }

  // One picture for each save, asked for once (`savedAt` tells a new one): a promise of a data URL, or of '' when the save has none.
  function pictureOf(save) {
    var kept = pictures[save.id];
    if (!kept || kept.savedAt !== save.savedAt) kept = pictures[save.id] = { savedAt: save.savedAt, url: saveGame.picture(save.id).catch(function () { return ''; }) };
    return kept.url;
  }

  function thumbnail(save) {
    var box = make('span', 'card__picture');
    box.innerHTML = NO_PICTURE;
    pictureOf(save).then(function (url) {
      if (!url) return;
      var image = make('img', 'card__image');
      image.alt = '';
      image.src = url;
      box.appendChild(image);
      box.classList.add('-picture');
    });
    return box;
  }

  function drawSaves(state) {
    var saves = savesById();
    // A save just deleted is gone from the `SaveGame` service's list a moment before the rows are: it is not drawn.
    var ids = state.items.map(function (item) { return item.id; }).filter(function (id) { return id.indexOf('save:') === 0 && saves[id.slice(5)]; });
    var signature = ids.map(function (id) { var save = saves[id.slice(5)]; return id + '|' + [save.name, save.info, save.campaign, save.savedAt].join('|'); }).join('\n');
    if (signature === drawnSaves) return;
    drawnSaves = signature;
    grid.textContent = '';
    ids.forEach(function (id) {
      var slot = id.slice(5), save = saves[slot];
      var card = make('div', 'card');
      var open = make('button', 'card__open');
      open.type = 'button';
      open.setAttribute('data-item', id);
      open.appendChild(thumbnail(save));
      var text = make('span', 'card__text');
      text.appendChild(make('span', 'card__name', tr(save.name)));
      if (save.campaign) text.appendChild(make('span', 'card__campaign', tr(save.campaign)));
      text.appendChild(make('span', 'card__info', tr(save.info)));
      open.appendChild(text);
      card.appendChild(open);
      var remove = make('button', 'card__delete');
      remove.type = 'button';
      remove.setAttribute('data-item', 'delete:' + slot);
      remove.setAttribute('data-delete', slot);
      remove.title = word('saves.holdToDelete', 'Hold to delete');
      remove.setAttribute('aria-label', word('saves.holdToDelete', 'Hold to delete'));
      remove.innerHTML = BIN;
      // A delete button is held, not clicked: a ring closes round it in the second it takes (`-holding`, from the service's `deleting`), and letting go before keeps the save.
      remove.addEventListener('pointerdown', function (event) {
        if (event.button !== 0) return;
        pressed = remove;
        saveGame.holdDelete(slot);
      });
      remove.addEventListener('pointerleave', letGo);
      card.appendChild(remove);
      grid.appendChild(card);
    });
  }
  function letGo() {
    if (!pressed) return;
    pressed = null;
    saveGame.releaseDelete();
  }
  document.addEventListener('pointerup', letGo, true);
  document.addEventListener('pointercancel', letGo, true);
  window.addEventListener('blur', letGo);
  document.addEventListener('keyup', function (event) { if (/^(Numpad)?Enter$/.test(event.code)) saveGame.releaseDelete(); }, true);

  function markHolding() {
    var deleting = (savedState && savedState.deleting) || '';
    Array.prototype.forEach.call(grid.querySelectorAll('[data-delete]'), function (button) { button.classList.toggle('-holding', button.getAttribute('data-delete') === deleting); });
  }
  function peekFocus(focused) {
    markHolding();
    if (!last || last.screen !== 'saves' || !focused || Date.now() - pointerAt < 600) return;
    var node = grid.querySelector('[data-item="' + focused + '"]');
    if (node && node.closest('.card').scrollIntoView) node.closest('.card').scrollIntoView({ block: 'nearest' });
  }
  saveGame.state().then(function (state) { savedState = state; if (last) render(last); });
  saveGame.onChange.on(function (state) { savedState = state; if (last) render(last); }, { sampleEvery: 0 });

  //#endregion

  //#region The licences

  var creditsState = null, drawnVisit = -1, licensesSteps = 0;
  function drawCredits() {
    var data = creditsState && creditsState.data;
    if (!data) { licencesScroll.textContent = ''; drawnVisit = -1; return; }
    var key = creditsState.visit + ':' + JSON.stringify(data);
    if (key === drawnVisit) return;
    drawnVisit = key;
    licencesScroll.textContent = '';
    if (data.failed) { licencesScroll.appendChild(make('p', 'credits__note', word('credits.unavailable', 'The list could not be read.'))); return; }
    var column = make('div', 'credits');
    data.sections.concat(data.licenses).forEach(function (block) {
      var section = make('section', 'credits__block');
      if (block.heading) section.appendChild(make('h3', 'credits__heading', block.heading));
      block.rows.forEach(function (row) {
        var line = make('p', 'credits__row');
        line.appendChild(make('span', 'credits__role', row[0]));
        line.appendChild(make('span', 'credits__who', row[1]));
        section.appendChild(line);
      });
      block.lines.forEach(function (text) { section.appendChild(make('p', 'credits__line', text)); });
      if (block.note) section.appendChild(make('p', 'credits__note', block.note));
      column.appendChild(section);
    });
    licencesScroll.appendChild(column);
  }
  credits.state().then(function (state) { creditsState = state; drawCredits(); });
  credits.onChange.on(function (state) { creditsState = state; drawCredits(); }, { sampleEvery: 0 });
  redraw.push(function () { drawnVisit = -1; drawCredits(); });
  // Up and down scroll the licences by steps (the service counts them), and the pointer's wheel scrolls them as it is.
  function scrollLicences(state, before) {
    if (!before || before.screen !== 'licenses') { licencesScroll.scrollTop = 0; licensesSteps = state.licensesScroll; return; }
    var delta = state.licensesScroll - licensesSteps;
    licensesSteps = state.licensesScroll;
    if (delta) licencesScroll.scrollBy({ top: delta * 96, behavior: 'smooth' });
  }

  //#endregion

  //#region The pointer and the keys

  function indexOf(node) {
    var id = node.getAttribute('data-item');
    return last ? last.items.map(function (item) { return item.id; }).indexOf(id) : -1;
  }
  // A click is a key on the intro and the title; on the menu a button does what it says, and a row of settings only takes the focus (its control does the rest).
  root.addEventListener('click', function (event) {
    if (!last) return;
    if (last.phase === 'intro' || last.phase === 'title') { flow.skip(); return; }
    var node = event.target.closest ? event.target.closest('[data-item]') : null;
    if (!node || !(last.phase === 'menu' || last.pauseSettings)) return;
    if (node.classList.contains('card__delete')) return;
    if (node.tagName === 'BUTTON') {
      pointerAt = Date.now();
      flow.activate(node.getAttribute('data-item'));
      if (node.hasAttribute('data-item') && node.getAttribute('data-item') !== 'controls') sounds.play(node.getAttribute('data-item') === 'back' ? 'back' : 'confirm');
    } else { pointerAt = Date.now(); flow.setFocus(indexOf(node)); }
  });
  // A pointer that MOVES: `mouseover` also comes when the page scrolls under a pointer that rests, which pulled the focus back to the row under it while the keyboard or the pad walked down.
  root.addEventListener('mousemove', function (event) {
    var node = last && (last.phase === 'menu' || last.pauseSettings) && event.target.closest ? event.target.closest('[data-item]') : null;
    if (node && indexOf(node) >= 0 && indexOf(node) !== last.focus) { pointerAt = Date.now(); flow.setFocus(indexOf(node)); }
  });

  // The keyboard, while the page holds it (a control was clicked): the game hears the rest itself, and the service takes both the same way. An arrow on a slider or a list is the service's too (the browser's own is stopped,
  // or the value would move twice).
  document.addEventListener('keydown', function (event) {
    if (!last || (last.phase === 'playing' && !last.pauseSettings)) return;
    if (event.repeat && !/^Arrow/.test(event.code)) return;
    flow.key(event.code);
    if (/^(Arrow|Space|Enter|Tab)/.test(event.code) && !last.controls) event.preventDefault();
  }, true);

  // Back in the Controls screen is also the step back in the service.
  el('controlsBack').addEventListener('click', function () { if (shownControls) flow.openControls(false); });

  //#endregion

  //#region The pause menu's entries

  // "Settings" opens this page over the pause menu; "Quit to main menu" asks twice, as Restart and Quit do: a game left by mistake is a game lost.
  el('settingsOpen').addEventListener('click', function () { flow.openPauseSettings(); });
  (function () {
    var button = el('toMainMenu'), armed = false, timer = 0, label = button.textContent;
    function disarm() {
      if (!armed) return;
      armed = false;
      clearTimeout(timer);
      button.classList.remove('-confirm');
      button.textContent = word('menu.toMainMenu', label);
    }
    button.addEventListener('click', function () {
      if (armed) { disarm(); flow.returnToMenu(); return; }
      armed = true;
      button.classList.add('-confirm');
      button.textContent = word('menu.confirm', 'Click again to confirm');
      timer = setTimeout(disarm, CONFIRM_MS);
    });
    document.addEventListener('mousedown', function (event) { if (armed && event.target !== button) disarm(); }, true);
    pause.onChange.on(function (state) { if (!state.open) disarm(); }, { sampleEvery: 0 });
  })();

  //#endregion

  flow.state().then(render);
  flow.onChange.on(render, { sampleEvery: 0 });
})();
