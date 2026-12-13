import { TextbookReview, assessment, coverage, grades, marked, pageRange } from '../core/document-review.js';
import { renderDocumentPage } from '../services/document-page.js';

const batch = 5;

// One bounded list and one optional bitmap. The panel reads a snapshot of
// the same job as the block reader, never the current workspace upload.
export function createTextbookPanel({ get, listen, jump, current, openPdf }) {
    const guide = get('Guide');
    const list = get('SectionList');
    const grade = get('Grade');
    const image = get('Image');
    const pageNumber = get('PageNumber');
    const fileNumber = get('FileNumber');
    const create = tag => guide.ownerDocument.createElement(tag);
    let review;
    let files = [];
    let first = 0;
    let layout = [];
    let request;
    let lastRender = Promise.resolve();
    for (const [value, label] of Object.entries({ '': 'Not marked', ...grades })) {
        const option = create('option');
        option.value = value;
        option.textContent = label;
        grade.append(option);
    }

    function closePage() {
        request?.abort();
        request = null;
        get('Preview').hidden = true;
        if (image.firstChild) image.firstChild.width = 0;
        image.replaceChildren();
        image.classList.remove('book-page__image--large');
        get('Enlarge').setAttribute('aria-pressed', 'false');
        get('PageTitle').textContent = get('PageState').textContent = '';
        if (review) get('Reader').hidden = !review.job.ids.length;
    }

    function showPage(file, number, gap = false) {
        const pdf = files[file - 1];
        if (!pdf) return;
        closePage();
        const { signal } = request = new AbortController();
        const label = `${pdf.name} · PDF page ${number}`;
        get('PageTitle').textContent = label;
        get('PageState').textContent = 'Opening the original page…';
        get('Enlarge').hidden = image.hidden = true;
        get('Preview').hidden = false;
        if (gap) get('Reader').hidden = true;
        get('HidePage').focus();
        get('Preview').scrollIntoView({ block: 'nearest' });
        // Do not open a second large file until the previous worker is gone.
        lastRender = lastRender.then(async () => {
            if (signal.aborted) return;
            const canvas = create('canvas');
            canvas.setAttribute('role', 'img');
            canvas.setAttribute('aria-label', label);
            try {
                await renderDocumentPage({ file: pdf, number, openPdf, canvas, signal });
                if (signal.aborted) return;
                image.append(canvas);
                image.hidden = get('Enlarge').hidden = false;
                image.scrollTop = image.scrollLeft = 0;
                get('PageState').textContent = gap ? 'No text was extracted. This image is for visual comparison only.' : '';
            } catch {
                if (!signal.aborted) get('PageState').textContent = 'Could not display this page. Check the original PDF.';
            }
        });
    }

    function showList() {
        list.replaceChildren();
        if (!review || !guide.open) return;
        const { sections, job } = review;
        const end = Math.min(first + batch, sections.length);
        const active = review.sectionAt(current());
        for (let i = first; i < end; i++) {
            const section = sections[i];
            const { stats, label, title, file, name } = section;
            const row = create('li');
            const button = create('button');
            button.type = 'button';
            button.dataset.section = i;
            button.disabled = !section.page;
            if (active === section) button.setAttribute('aria-current', 'location');
            const top = create('span');
            top.textContent = [files.length > 1 && `D${file} · ${name}`, pageRange(section),
                section.estimated && 'Estimated', active === section && 'Current'].filter(Boolean).join(' · ');
            const heading = create('strong');
            heading.textContent = title ? `${label} · ${title}` : label;
            const notes = create('span');
            const fields = [coverage(stats, section.count, job.ai)];
            if (stats.unreadable) fields.push(`${stats.unreadable} pages without study text`);
            if (stats.damaged) fields.push(`${stats.damaged} page${stats.damaged === 1 ? '' : 's'} with damaged text`);
            if (stats.formulas) fields.push(`${stats.formulas} formula page${stats.formulas === 1 ? '' : 's'}`);
            notes.textContent = fields.join(' · ');
            button.append(top, heading, notes);
            if (review.gradable && stats.ready) {
                const scores = create('span');
                scores.textContent = assessment(stats);
                button.append(scores);
            }
            row.append(button);
            list.append(row);
        }
        get('SectionNav').hidden = sections.length <= batch;
        get('SectionRange').textContent = `${first + 1}–${end} of ${sections.length}`;
        get('Earlier').disabled = !first;
        get('Later').disabled = end === sections.length;
    }

    function marks() {
        const stats = review.totals;
        const available = review.gradable && stats.ready;
        get('Marks').hidden = !available;
        get('Marks').textContent = available ? `Your checks: ${assessment(stats)}` : '';
        get('Unmarked').hidden = !available || marked(stats) === stats.ready;
    }

    function visit(file, page) {
        const target = review.job.source.pages.get(`D${file}:P${page}`);
        if (!target || !page) {
            get('PageHint').textContent = 'Page not found. Use the PDF page number, counting from 1.';
            return;
        }
        get('PageHint').textContent = '';
        guide.open = false;
        if (target.ids.length) jump(review.job.ids.indexOf(target.ids[0]));
        else showPage(file, page, true);
    }

    listen(guide, 'toggle', showList);
    listen(get('PageForm'), 'submit', event => {
        event.preventDefault();
        if (review) visit(fileNumber.valueAsNumber, pageNumber.valueAsNumber);
    });
    listen(list, 'click', event => {
        const button = event.target.closest('button[data-section]');
        if (!button) return;
        const section = review.sections[Number(button.dataset.section)];
        if (section.count) { guide.open = false; jump(section.start); }
        else visit(section.file, section.page);
    });
    listen(get('Earlier'), 'click', () => { first -= batch; showList(); list.querySelector('button:enabled')?.focus(); });
    listen(get('Later'), 'click', () => { first += batch; showList(); list.querySelector('button:enabled')?.focus(); });
    listen(get('Layout'), 'click', () => {
        guide.open = false;
        jump(layout.find(position => position > current()) ?? layout[0]);
    });
    listen(get('SeePage'), 'click', () => {
        const block = review.job.source.blocks.get(review.job.ids[current()]);
        showPage(block.file, block.page);
    });
    listen(get('HidePage'), 'click', () => {
        const gap = get('Reader').hidden;
        closePage();
        (gap ? guide.querySelector('summary') : get('SeePage')).focus();
    });
    listen(get('Enlarge'), 'click', () => {
        const large = image.classList.toggle('book-page__image--large');
        get('Enlarge').setAttribute('aria-pressed', String(large));
        if (large) image.focus();
    });
    listen(grade, 'change', () => {
        if (!review.mark(current(), grade.value)) grade.value = review.grade(review.job.ids[current()]);
        marks();
        showList();
    });
    listen(get('Unmarked'), 'click', () => {
        const next = review.nextUnmarked(current());
        if (next === current()) grade.focus();
        else if (next >= 0) jump(next);
    });

    function reset() {
        closePage();
        review = null;
        files = [];
        layout = [];
        first = 0;
        guide.open = false;
        guide.hidden = true;
        list.replaceChildren();
        grade.value = '';
        get('PageWarning').textContent = get('PageHint').textContent = get('Marks').textContent = '';
    }

    return {
        get review() { return review; }, closePage, reset,
        load(job, selection) {
            reset();
            files = selection;
            review = new TextbookReview(job);
            const { sections, totals } = review;
            const chapters = sections.filter(s => /^(Chapter|Unit) /.test(s.label)).length;
            guide.hidden = !totals.pages;
            const one = totals.pages === 1;
            get('GuideTitle').textContent = chapters ? 'Chapters & pages' : one ? 'PDF page' : 'PDF pages';
            get('GuideCount').textContent = `${chapters ? `${chapters} chapters · ` : ''}${totals.pages} ${one ? 'page' : 'pages'}`;
            get('GuideHint').textContent = chapters
                ? 'Check chapter boundaries against the PDF. Page numbers count from the first PDF page, including the cover.'
                : 'Jump by PDF page, counting from the first page of the file.';
            fileNumber.value = pageNumber.value = 1;
            fileNumber.max = Math.max(files.length, 1);
            get('FileLabel').hidden = fileNumber.hidden = files.length < 2;
            get('SeePage').hidden = !files.length;
            if (totals.layout) job.ids.forEach((id, i) => {
                const block = job.source.blocks.get(id);
                if (!block.index && review.warnings.has(`D${block.file}:P${block.page}`)) layout.push(i);
            });
            get('Layout').hidden = !layout.length;
            marks();
            return totals;
        },
        select(position) {
            closePage();
            const { job } = review;
            const id = job.ids[position];
            const block = job.source.blocks.get(id);
            const section = review.sectionAt(position);
            fileNumber.value = block.file;
            pageNumber.value = block.page;
            first = Math.floor(review.sections.indexOf(section) / batch) * batch;
            get('PageHint').textContent = '';
            get('PageWarning').textContent = review.warnings.get(`D${block.file}:P${block.page}`)?.message || '';
            get('PageWarning').hidden = !get('PageWarning').textContent;
            get('Check').hidden = !review.gradable || !job.studyText(id);
            grade.value = review.grade(id);
            grade.querySelector('[value="explained"]').disabled = !review.canExplain(id);
            showList();
            return section;
        }
    };
}
