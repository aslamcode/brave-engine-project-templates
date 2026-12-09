// The choices of the settings page. A <select> in index.html (or one that menu.js writes) stays in the page, hidden, as the model: the code goes on reading and writing `select.value`, `select.disabled`, its options and its
// `change` event, and what is drawn follows it. `data-choice="segmented"` draws a few short words side by side, the chosen one underlined; `data-choice="list"` draws a button that opens a list. The list is a plain panel inside
// `#flow`, under the button (over it with `data-drop="up"`), and it takes the keyboard while it is open: the pad and the arrows move in it through `window.menuChoice` (see menu.js), and the page hears of it by the event
// `choice-open` (document: `{ open, select }`; a scrim dims the page under the list) and `choice-highlight` (the select: `{ value }`, the option the pointer or the arrows are on). A plain script loaded after hud.js, whose `word` it does not need.
(function () {
  var open = null;
  var valueOf = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  var disabledOf = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'disabled');

  function make(tag, className) {
    var node = document.createElement(tag);
    node.className = className;
    return node;
  }

  // What the code does to the <select> reaches what draws it: the value it sets, whether it is disabled, the options it writes again.
  function follow(select, refresh) {
    Object.defineProperty(select, 'value', { configurable: true, get: function () { return valueOf.get.call(select); }, set: function (next) { valueOf.set.call(select, next); refresh(); } });
    Object.defineProperty(select, 'disabled', { configurable: true, get: function () { return disabledOf.get.call(select); }, set: function (next) { disabledOf.set.call(select, next); refresh(); } });
    new MutationObserver(refresh).observe(select, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled'] });
  }

  function hide(select) {
    select.classList.add('choice__native');
    select.setAttribute('tabindex', '-1');
    select.setAttribute('aria-hidden', 'true');
  }

  function pick(select, index) {
    if (select.disabled || index === select.selectedIndex || !select.options[index]) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  //#region Segmented

  function segmented(select) {
    var box = make('span', 'choice');
    var buttons = [];
    box.setAttribute('role', 'radiogroup');
    hide(select);
    select.parentNode.insertBefore(box, select);

    // The buttons are made again only when the options are others in number: the options are written after the control is (menu.js fills them), and again when the language changes.
    function refresh() {
      var options = Array.prototype.slice.call(select.options);
      if (buttons.length !== options.length) {
        box.textContent = '';
        buttons = options.map(function (option, index) {
          var button = make('button', 'choice__word');
          button.type = 'button';
          button.setAttribute('role', 'radio');
          // A press does not take the keyboard into the page: the keys stay with the game (and with `GameFlow`).
          button.addEventListener('mousedown', function (event) { event.preventDefault(); });
          button.addEventListener('click', function () { pick(select, index); });
          box.appendChild(button);
          return button;
        });
      }
      options.forEach(function (option, index) {
        var chosen = index === select.selectedIndex;
        if (buttons[index].textContent !== option.textContent) buttons[index].textContent = option.textContent;
        buttons[index].classList.toggle('-chosen', chosen);
        buttons[index].setAttribute('aria-checked', chosen ? 'true' : 'false');
        buttons[index].disabled = select.disabled;
      });
      box.classList.toggle('-disabled', select.disabled);
    }
    follow(select, refresh);
    refresh();
  }

  //#endregion

  //#region List

  function list(select) {
    var button = make('button', 'pick');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    hide(select);
    select.parentNode.insertBefore(button, select);

    function refresh() {
      var option = select.options[select.selectedIndex];
      button.textContent = option ? option.textContent : '';
      button.disabled = select.disabled;
      if (open && open.select === select) build(open);
    }
    follow(select, refresh);
    button.addEventListener('mousedown', function (event) { event.preventDefault(); });
    button.addEventListener('click', function () {
      if (select.disabled) return;
      if (open && open.select === select) close(); else show(select, button);
    });
    refresh();
  }

  function show(select, button) {
    close();
    var popup = make('div', 'options');
    popup.setAttribute('role', 'listbox');
    var state = { select: select, button: button, popup: popup, rows: [], active: -1 };
    var scrim = make('div', 'options__scrim');
    state.scrim = scrim;
    (button.closest('.shell') || document.body).appendChild(scrim);
    (button.closest('.shell') || document.body).appendChild(popup);
    open = state;
    button.setAttribute('aria-expanded', 'true');
    place(state);
    build(state, true);
    document.dispatchEvent(new CustomEvent('choice-open', { detail: { open: true, select: select } }));
  }

  function close() {
    if (!open) return;
    var state = open;
    open = null;
    state.button.setAttribute('aria-expanded', 'false');
    state.popup.remove();
    if (state.scrim) state.scrim.remove();
    document.dispatchEvent(new CustomEvent('choice-open', { detail: { open: false, select: state.select } }));
  }

  function build(state, fresh) {
    var options = Array.prototype.slice.call(state.select.options), chosen = state.select.selectedIndex;
    var keep = !fresh && state.rows[state.active] ? state.rows[state.active].index : chosen;
    state.popup.textContent = '';
    state.rows = options.map(function (option, index) {
      var node = make('div', 'options__item' + (index === chosen ? ' -chosen' : ''));
      node.setAttribute('role', 'option');
      node.setAttribute('aria-selected', index === chosen ? 'true' : 'false');
      node.textContent = option.textContent;
      node.addEventListener('mousedown', function (event) { event.preventDefault(); });
      node.addEventListener('mousemove', function () { activate(state, index, false); });
      node.addEventListener('click', function () { choose(state, index); });
      state.popup.appendChild(node);
      return { index: index, node: node };
    });
    activate(state, keep, true);
  }

  function activate(state, at, scroll) {
    if (state.active >= 0 && state.rows[state.active]) state.rows[state.active].node.classList.remove('-active');
    state.active = state.rows.length ? Math.min(Math.max(at, 0), state.rows.length - 1) : -1;
    var row = state.rows[state.active];
    if (!row) return;
    row.node.classList.add('-active');
    if (scroll) {
      var top = row.node.offsetTop, bottom = top + row.node.offsetHeight;
      if (top < state.popup.scrollTop) state.popup.scrollTop = top;
      else if (bottom > state.popup.scrollTop + state.popup.clientHeight) state.popup.scrollTop = bottom - state.popup.clientHeight;
    }
    state.select.dispatchEvent(new CustomEvent('choice-highlight', { detail: { value: state.select.options[row.index].value } }));
  }

  function choose(state, index) {
    var select = state.select;
    close();
    pick(select, index);
  }

  // Under the button, as wide as it is (and never narrower than a name needs); over it when there is no room below or the select asks for it.
  function place(state) {
    var rect = state.button.getBoundingClientRect(), width = Math.max(rect.width, 200);
    var below = window.innerHeight - rect.bottom - 16, above = rect.top - 16;
    var up = state.select.getAttribute('data-drop') === 'up' ? above >= 140 : below < 200 && above > below;
    var popup = state.popup;
    popup.classList.toggle('-up', up);
    popup.style.setProperty('--x', Math.round(Math.min(Math.max(rect.right - width, 8), Math.max(window.innerWidth - width - 8, 8))) + 'px');
    popup.style.setProperty('--w', Math.round(width) + 'px');
    popup.style.setProperty('--h', Math.round(Math.max(140, Math.min(320, up ? above : below))) + 'px');
    if (up) popup.style.setProperty('--b', Math.round(window.innerHeight - rect.top + 6) + 'px');
    else popup.style.setProperty('--y', Math.round(rect.bottom + 6) + 'px');
  }

  // The keys while a list is open are the list's, and nothing under it hears them: the window sees a key before the page's own handlers, so it is stopped here.
  window.addEventListener('keydown', function (event) {
    if (!open) return;
    event.stopPropagation();
    var state = open;
    switch (event.key) {
      case 'Escape': case 'Tab': event.preventDefault(); close(); return;
      case 'ArrowDown': event.preventDefault(); activate(state, state.active + 1, true); return;
      case 'ArrowUp': event.preventDefault(); activate(state, state.active - 1, true); return;
      case 'Home': event.preventDefault(); activate(state, 0, true); return;
      case 'End': event.preventDefault(); activate(state, state.rows.length - 1, true); return;
      case 'Enter': event.preventDefault(); if (state.rows[state.active]) choose(state, state.rows[state.active].index); return;
      default: break;
    }
  }, true);
  window.addEventListener('keyup', function (event) { if (open) event.stopPropagation(); }, true);

  // A press anywhere else closes it (and goes on to what it was on); so do the window changing size and losing the focus. A page that scrolls moves it with its button.
  document.addEventListener('mousedown', function (event) {
    if (open && !open.popup.contains(event.target) && !open.button.contains(event.target)) close();
  }, true);
  window.addEventListener('scroll', function (event) {
    if (!open || !event.target.contains || !event.target.contains(open.button)) return;
    var rect = open.button.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) close(); else place(open);
  }, true);
  window.addEventListener('resize', close);
  window.addEventListener('blur', close);

  //#endregion

  function enhance(select) {
    if (select.getAttribute('data-choice') === 'list') list(select); else segmented(select);
  }

  window.menuChoice = {
    enhance: enhance,
    isOpen: function () { return !!open; },
    // The pad's way in and through (and the keys the game hears): open the list of a <select>, move in it, choose, close.
    open: function (select) {
      var button = select.previousElementSibling;
      if (button && !select.disabled) show(select, button);
      return !!open;
    },
    move: function (delta) { if (open) activate(open, open.active + delta, true); },
    choose: function () { if (open && open.rows[open.active]) choose(open, open.rows[open.active].index); },
    close: close,
    // A segmented choice by the keys: the next word, and the first after the last.
    next: function (select) { if (select.options.length > 1) pick(select, (Math.max(select.selectedIndex, 0) + 1) % select.options.length); },
    isSegmented: function (select) { return select.getAttribute('data-choice') === 'segmented'; }
  };

  Array.prototype.forEach.call(document.querySelectorAll('select[data-choice]'), enhance);
})();
