/**
 * Isian teks bebas dengan saran (pola combobox ARIA, mengikuti aplikasi SAPI):
 * ketik untuk menyaring, panah untuk memilih, Enter atau klik untuk mengisi, Esc untuk menutup.
 * Untuk pilihan tetap, pakai <select class="form-control"> biasa; gayanya diatur di style.css.
 *
 * options: () => [{ value, hint? }], dipanggil tiap kali daftar dibuka.
 */
function attachCombobox(input, { options, newLabel, noun, onChoose }) {
    const id = `${input.id}-list`;
    const wrap = document.createElement('div');
    wrap.className = 'combo';
    input.replaceWith(wrap);
    wrap.innerHTML = `<ul class="combo-list" id="${id}" role="listbox" aria-label="Saran ${escapeHtml(noun)}" hidden></ul><p class="visually-hidden" role="status"></p>`;
    wrap.prepend(input);
    const list = wrap.querySelector('ul');
    const live = wrap.querySelector('p');

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', id);
    input.autocomplete = 'off';

    let items = [];
    let active = -1;

    function setActive(index) {
        active = index;
        [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === index)));
        if (index < 0) return input.removeAttribute('aria-activedescendant');
        input.setAttribute('aria-activedescendant', list.children[index].id);
        list.children[index].scrollIntoView({ block: 'nearest' });
    }

    function close() {
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        setActive(-1);
    }

    function choose(item) {
        input.value = item.value;
        close();
        onChoose?.(item);
    }

    function highlight(value, q) {
        const at = q ? value.toLowerCase().indexOf(q) : -1;
        if (at < 0) return escapeHtml(value);
        return `${escapeHtml(value.slice(0, at))}<strong>${escapeHtml(value.slice(at, at + q.length))}</strong>${escapeHtml(value.slice(at + q.length))}`;
    }

    function render() {
        const q = input.value.trim().toLowerCase();
        const all = options();
        const found = all.filter(o => o.value.toLowerCase().includes(q)).slice(0, 8);
        const isNew = q !== '' && !all.some(o => o.value.toLowerCase() === q);
        items = isNew ? [...found, { value: input.value.trim(), isNew: true }] : found;
        list.innerHTML = items.map((o, i) => `
            <li class="combo-option${o.isNew ? ' is-new' : ''}" role="option" id="${id}-${i}" data-index="${i}" aria-selected="false">
                <span class="combo-text">${o.isNew ? escapeHtml(newLabel(o.value)) : highlight(o.value, q)}</span>
                ${o.hint ? `<small>${escapeHtml(o.hint)}</small>` : ''}
            </li>`).join('');
        list.hidden = items.length === 0;
        input.setAttribute('aria-expanded', String(items.length > 0));
        setActive(-1);
        live.textContent = q || found.length ? `${found.length} saran ${noun}.` : '';
    }

    list.addEventListener('mousedown', e => e.preventDefault()); // jaga fokus di input
    list.addEventListener('click', e => {
        const el = e.target.closest('[data-index]');
        if (el) choose(items[el.dataset.index]);
    });
    input.addEventListener('input', render);
    input.addEventListener('focus', render);
    input.addEventListener('click', () => { if (list.hidden) render(); });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (list.hidden) render();
            if (!items.length) return;
            e.preventDefault();
            setActive(active < 0 && e.key === 'ArrowUp' ? items.length - 1 : (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        } else if (e.key === 'Enter' && !list.hidden && active >= 0) {
            e.preventDefault();
            choose(items[active]);
        } else if (e.key === 'Escape' && !list.hidden) {
            e.stopPropagation(); // Esc pertama hanya menutup daftar, bukan popup
            close();
        }
    });
}
