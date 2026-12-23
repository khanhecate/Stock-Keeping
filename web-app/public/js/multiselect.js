/**
 * Dropdown pilih banyak: tombol yang membuka daftar centang, dengan "Semua" sebagai bawaan.
 * Tidak ada yang dicentang = semua. Nilai terpilih dibaca dari form lewat FormData.getAll(name).
 *
 * multiSelect({ name, label, noun, options: [[nilai, teks]] }) mengembalikan HTML; panggil setupMultiSelect(form) setelah dipasang.
 */
const MULTI_SEARCH_FROM = 8; // daftar sepanjang ini mendapat kotak cari

function multiSelect({ name, label, noun, options }) {
    const id = `multi-${name}`;
    return `
        <div class="form-group multi" data-noun="${escapeHtml(noun)}">
            <label for="${id}" id="${id}-label">${escapeHtml(label)}</label>
            <button type="button" class="form-control multi-button" id="${id}" popovertarget="${id}-panel" aria-labelledby="${id}-label ${id}-text">
                <span class="multi-text" id="${id}-text">Semua ${escapeHtml(noun)}</span>${icon('chevron-down')}
            </button>
            <div class="multi-panel" id="${id}-panel" popover role="group" aria-labelledby="${id}-label">
                ${options.length >= MULTI_SEARCH_FROM ? `<input type="search" class="form-control multi-search" placeholder="Cari ${escapeHtml(noun)}" aria-label="Cari ${escapeHtml(noun)}" autocomplete="off" spellcheck="false">` : ''}
                <div class="multi-list">
                    <label class="multi-option"><input type="checkbox" class="multi-all" checked> <span>Semua ${escapeHtml(noun)}</span></label>
                    ${options.map(([value, text]) => `<label class="multi-option"><input type="checkbox" name="${name}" value="${escapeHtml(String(value))}"> <span>${escapeHtml(text)}</span></label>`).join('')}
                    <p class="multi-none" role="status"></p>
                </div>
            </div>
        </div>`;
}

function setupMultiSelect(root) {
    root.querySelectorAll('.multi').forEach(wrap => {
        const { noun } = wrap.dataset;
        const button = wrap.querySelector('.multi-button');
        const panel = wrap.querySelector('.multi-panel');
        const search = wrap.querySelector('.multi-search');
        const all = wrap.querySelector('.multi-all');
        const none = wrap.querySelector('.multi-none');
        const boxes = [...wrap.querySelectorAll('.multi-list input[name]')];
        const textOf = box => box.nextElementSibling.textContent;

        const filter = () => {
            const q = search ? search.value.trim().toLowerCase() : '';
            const shown = boxes.filter(box => {
                const match = textOf(box).toLowerCase().includes(q);
                box.parentElement.hidden = !match;
                return match;
            });
            all.parentElement.hidden = q !== '';
            none.textContent = q && !shown.length ? `Tidak ada ${noun} yang cocok.` : '';
        };

        panel.addEventListener('change', e => {
            if (e.target === search) return;
            if (e.target === all) boxes.forEach(box => { box.checked = false; });
            const chosen = boxes.filter(box => box.checked);
            all.checked = chosen.length === 0;
            wrap.querySelector('.multi-text').textContent = chosen.length === 0 ? `Semua ${noun}`
                : chosen.length <= 2 ? chosen.map(textOf).join(', ') : `${chosen.length} ${noun} dipilih`;
        });
        search?.addEventListener('input', filter);
        panel.addEventListener('beforetoggle', e => {
            if (e.newState !== 'open') return;
            panel.style.width = `${button.offsetWidth}px`;
            if (search) search.value = '';
            filter();
        });
        panel.addEventListener('toggle', e => { if (e.newState === 'open') (search || all).focus(); });
        wrap.addEventListener('keydown', e => {
            if (e.isComposing || !panel.matches(':popover-open')) return;
            if (e.key === 'Enter' && e.target !== button) e.preventDefault(); // jangan mengirim form dari dalam daftar
            if (e.key === 'Escape') {
                e.stopPropagation(); // Esc pertama hanya menutup daftar, bukan popup
                e.preventDefault();
                panel.hidePopover();
                button.focus();
            }
        });
    });
}
