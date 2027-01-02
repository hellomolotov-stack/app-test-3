const example = 'я люблю фотографировать. кто из вас стал брать заказы? что вы теперь снимаете просто для себя?';

function node(tag, cls, text = '') {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    return el;
}

function action(cls, title, run) {
    const button = node('button', cls, title);
    button.type = 'button';
    button.addEventListener('click', () => run());
    return button;
}

// Never put drafts in reader state, click labels or checkout.
// Without a user ID, a shared browser must not show one guest another guest's notes.
export function createResearchInvitation({ key, isMember, onCard, onContact, onRead }) {
    const persistent = !!key && !key.endsWith(':guest');
    const storageKey = name => key + ':private:' + name;
    const drafts = { answer: '', question: '' };
    const warnings = {};
    if (persistent) {
        for (const name of Object.keys(drafts)) {
            try {
                drafts[name] = localStorage.getItem(storageKey(name)) || '';
            } catch {
                warnings[name] = 'не удалось прочитать запись на устройстве';
            }
        }
    }

    function save(name, value) {
        drafts[name] = value;
        if (!persistent) return;
        try {
            if (value) localStorage.setItem(storageKey(name), value);
            else localStorage.removeItem(storageKey(name));
            delete warnings[name];
        } catch {
            warnings[name] = value
                ? 'не удалось сохранить изменения на устройстве'
                : 'не удалось удалить запись с устройства';
        }
    }

    function editor(name) {
        const personal = name === 'answer';
        const field = node('div', 'ri-field');
        const input = node('textarea', 'ri-' + name);
        input.setAttribute('aria-label', personal ? 'мой ответ о призвании' : 'вопрос для мастермайнда');
        input.placeholder = personal ? 'я бы вернулся к…' : 'хочу спросить у тех, кто…';
        input.rows = personal ? 3 : 4;
        input.maxLength = personal ? 900 : 380;
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.value = drafts[name];
        const tools = node('div', 'ri-tools');
        const status = node('span', 'ri-hint');
        status.setAttribute('role', 'status');
        const erase = action('ri-delete', personal ? 'удалить ответ' : 'удалить черновик', () => {
            input.value = '';
            update();
            input.focus({ preventScroll: true });
        });
        const sample = action('ri-example', 'показать пример', () => {
            input.value = example;
            update();
            input.focus({ preventScroll: true });
        });
        function reflect() {
            const hasText = !!input.value;
            erase.hidden = !hasText && !warnings[name];
            sample.hidden = personal || hasText || !!warnings[name];
            const hint = warnings[name] || (!persistent
                ? 'до закрытия исследования'
                : hasText ? 'на этом устройстве' : 'видишь только ты');
            if (status.textContent !== hint) status.textContent = hint;
        }
        function update() {
            save(name, input.value);
            reflect();
        }
        for (const type of ['input', 'change', 'beforeinput', 'keydown', 'keyup']) {
            input.addEventListener(type, e => {
                e.stopPropagation();
                if (e.type === 'input') update();
                if (e.key === 'Escape') input.blur();
            });
        }
        reflect();
        tools.append(sample, erase, status);
        field.append(input, tools);
        return field;
    }

    function personalAnswer() {
        const box = node('div', 'ri-note');
        const field = editor('answer');
        const label = () => drafts.answer ? 'мой ответ' : 'записать для себя';
        const toggle = action('ri-personal', label(), () => {
            field.hidden = !field.hidden;
            toggle.setAttribute('aria-expanded', String(!field.hidden));
            toggle.textContent = field.hidden ? label() : 'свернуть ответ';
            if (!field.hidden) field.querySelector('textarea').focus();
        });
        field.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        box.append(toggle, field);
        return box;
    }

    function render() {
        const box = node('section', 'research-invite');
        box.setAttribute('aria-label', 'мастермайнд в горах');
        box.append(
            personalAnswer(),
            node('h3', 'ri-heading', 'а что ты спросил бы у тех, кто уже попробовал?'),
            node('div', 'ri-intro', 'на мастермайнде в горах один из нас задаёт вопрос. остальные рассказывают, как было у них'),
            editor('question'),
        );
        const info = node('div', 'ri-info');
        info.append(node('div', '', 'дату согласуем с тобой в чате. черновик останется у тебя. можно просто слушать. разговор записываем для конспекта клуба'));
        const member = isMember();
        if (member) {
            box.append(action('ri-action', 'обсудить дату с организаторами', onContact), info);
        } else {
            const more = action('ri-action', 'как прийти со своим вопросом', () => {
                if (isMember()) return onContact();
                info.hidden = !info.hidden;
                more.setAttribute('aria-expanded', String(!info.hidden));
                if (!info.hidden) info.scrollIntoView({ block: 'nearest' });
            });
            more.setAttribute('aria-expanded', 'false');
            info.hidden = true;
            info.append(action('ri-card', 'что даёт карта', onCard));
            box.append(
                more,
                node('div', 'ri-access', 'предложить тему можно с картой интеллигента'),
                info,
            );
        }
        const read = action('ri-read', 'читать дальше', onRead);
        read.append(node('span', 'ri-hint', member ? 'ещё 15 наблюдений' : 'ещё 15 с картой'));
        box.append(read);
        return box;
    }

    function collection() {
        if (!drafts.answer && !drafts.question && !Object.keys(warnings).length) return null;
        const box = node('section', 'research-invite ri-saved');
        box.append(node('h2', 'ri-heading', 'поиск призвания'), personalAnswer());
        box.append(node('div', 'ri-intro', 'мой вопрос для мастермайнда'), editor('question'));
        if (isMember()) box.append(action('ri-action', 'обсудить дату с организаторами', onContact));
        return box;
    }

    function destroy() {
        drafts.question = drafts.answer = '';
    }
    return { render, collection, destroy, question: () => drafts.question.trim() };
}
