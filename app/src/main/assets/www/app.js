import { createPlaceholderRotation } from './copy.js';
import {
  today,
  addDays,
  dayNumber,
  fromDay,
  daysBetween,
  fmt,
  roundUp,
  stats,
  originalTargets,
  dates,
  scheduled,
  trainingDays,
  weekday,
  validateChallenge,
  parseBackup,
  chartPoints,
  catchup,
  suggestedDeadline,
  repeatChallenge,
  allocate,
  weeklyReview,
  monthEnd,
  challengeLink,
  linkKinds,
} from './core.js';
const $ = (s) => document.querySelector(s),
  esc = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
const nextChallengePlaceholder = createPlaceholderRotation();
let reviewPeriod = 'current';
const uid = () => crypto.randomUUID(),
  key = 'stride-v1',
  weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let challenges = [],
  view = 'today',
  filter = 'active',
  selected = null,
  revision = 0,
  modalRevision = 0,
  loadError = false,
  recoveryRaw = null;
let displayedDay = today(),
  displayedOffset = new Date().getTimezoneOffset(),
  dayTimer;
const main = $('#main'),
  modal = $('#modal');
const dateLabel = (d) =>
  new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const dateRange = (c) => `${dateLabel(c.start)} — ${dateLabel(c.end)} ${c.end.slice(0, 4)}`;
const run = (c) => /km|mile|run|walk/i.test(c.unit + ' ' + c.name),
  quick = (c) => c.quickAdd || (run(c) ? 1 : 25);
const scheduleLabel = (c) =>
  c.mode === 'total'
    ? `${
        trainingDays(c).length === 7
          ? 'Every day'
          : trainingDays(c)
              .map((d) => weekdays[d])
              .join(', ')
      } · flexible total`
    : (c.schedule?.weekly || 7) < trainingDays(c).length
      ? `${c.schedule.weekly} sessions / week · ${fmt(c.goal)} ${esc(c.unit)} each`
      : `${fmt(c.goal)} ${esc(c.unit)} · ${
          trainingDays(c).length === 7
            ? 'every day'
            : trainingDays(c)
                .map((d) => weekdays[d])
                .join(', ')
        }`;
function nativeRead() {
  if (!window.StrideAndroid?.getData) return false;
  const raw = window.StrideAndroid.getData();
  if (!raw) return false;
  recoveryRaw = raw;
  const parsed = JSON.parse(raw);
  revision = parsed.revision || 0;
  challenges = parseBackup(raw);
  loadError = false;
  recoveryRaw = null;
  return true;
}
try {
  if (!nativeRead()) {
    const raw = localStorage.getItem(key);
    if (raw) {
      recoveryRaw = raw;
      challenges = parseBackup(raw);
      recoveryRaw = null;
    }
  }
} catch (e) {
  loadError = true;
}
function persist(next = challenges, { restore = false } = {}) {
  try {
    if (loadError && !restore) {
      toast('Restore a backup before changing progress. Your unreadable data has been kept.');
      return false;
    }
    next.forEach(validateChallenge);
    if (window.StrideAndroid?.saveData) {
      if (modal.open && modalRevision !== revision) {
        close();
        render();
        toast('A widget updated your progress. Reopen this action to use the latest data.');
        return false;
      }
      const payload = JSON.stringify({ version: 2, challenges: next });
      const recovering = loadError && restore;
      if (recovering && !window.StrideAndroid.restoreData)
        throw Error('Update the Android app to recover unreadable data.');
      const newRevision = recovering
        ? window.StrideAndroid.restoreData(payload, recoveryRaw)
        : window.StrideAndroid.saveData(payload, revision);
      if (newRevision < 0) {
        nativeRead();
        close();
        render();
        toast('Progress changed elsewhere. Please try that action again.');
        return false;
      }
      revision = newRevision;
    } else {
      if (loadError && restore) {
        if (localStorage.getItem(key) !== recoveryRaw)
          throw Error('Saved data changed. Reload before restoring.');
        localStorage.setItem('stride-recovery-v1', recoveryRaw);
      }
      localStorage.setItem(key, JSON.stringify({ version: 2, challenges: next }));
    }
    challenges = next;
    return true;
  } catch (e) {
    toast('Could not save: ' + e.message);
    return false;
  }
}
function scheduleDayRefresh() {
  clearTimeout(dayTimer);
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 100);
  dayTimer = setTimeout(() => refreshCurrentDay(), Math.max(100, midnight.getTime() - Date.now()));
}
function refreshDayDrafts() {
  const form = $('#log-form');
  if (form) {
    const c = challenges.find((c) => c.id === form.dataset.challengeId);
    if (c) {
      const date = $('#date'),
        max = c.end < today() ? c.end : today();
      date.max = max;
      if (form.dataset.followsToday === 'true' && max >= c.start) date.value = max;
    }
  }
  const challengeForm = $('#challenge-form');
  if (challengeForm) challengeForm.dispatchEvent(new Event('change'));
  const planDate = $('#plan-end');
  if (planDate) {
    planDate.min = today();
    planDate.dispatchEvent(new Event('input'));
  }
}
function refreshCurrentDay({ force = false, readNative = false } = {}) {
  const day = today(),
    offset = new Date().getTimezoneOffset(),
    changed = day !== displayedDay || offset !== displayedOffset;
  if (readNative && window.StrideAndroid?.getData) {
    try {
      nativeRead();
    } catch (e) {
      toast('Could not load device data.');
    }
  }
  if (changed || force) {
    displayedDay = day;
    displayedOffset = offset;
    render();
    if (changed) refreshDayDrafts();
  }
  scheduleDayRefresh();
}
window.refreshNative = () => refreshCurrentDay({ force: true, readNative: true });
window.onAppResume = window.refreshNative;
if (!loadError && window.StrideAndroid?.saveData && !window.StrideAndroid.getData()) persist();
let toastTimer;
function toast(message, undo = null) {
  let box = $('#toast');
  clearTimeout(toastTimer);
  if (modal.open) {
    $('#toast').classList.remove('visible');
    box = $('#dialog-status');
    if (!box) {
      box = document.createElement('div');
      box.id = 'dialog-status';
      box.className = 'dialog-status';
      box.setAttribute('role', 'status');
      $('#modal-content').append(box);
    }
  }
  box.replaceChildren();
  const label = document.createElement('span');
  label.textContent = message;
  box.append(label);
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Undo';
    b.onclick = () => {
      clearTimeout(toastTimer);
      undo();
    };
    box.append(b);
  }
  if (modal.open) {
    box.scrollIntoView({ block: 'nearest' });
    return;
  }
  box.classList.add('visible');
  toastTimer = setTimeout(() => box.classList.remove('visible'), undo ? 10000 : 4000);
}
function open(content) {
  modalRevision = revision;
  $('#modal-content').innerHTML = content;
  if (!modal.open) modal.showModal();
}
function close() {
  modal.close();
}
function title(text) {
  return `<div class="modal-heading"><h2>${text}</h2><button class="icon-button" data-action="close" aria-label="Close dialog">×</button></div>`;
}
const logs = () =>
  challenges
    .flatMap((c) => c.logs.map((l) => ({ ...l, challenge: c })))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.time || '').localeCompare(a.time || '') ||
        b.id.localeCompare(a.id),
    );
function go(next) {
  view = next;
  selected = null;
  render();
  window.scrollTo(0, 0);
}
function render() {
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === view);
    b.setAttribute('aria-current', b.dataset.nav === view ? 'page' : 'false');
  });
  if (selected) return detail();
  if (view === 'today') return renderToday();
  if (view === 'activity') return activity();
  if (view === 'insights') return insights();
  renderChallenges();
}
function heading(kicker, heading, sub, action = true) {
  return `<div class="heading"><div><div class="eyebrow">${kicker}</div><h1>${heading}</h1><p>${sub}</p></div>${action ? '<button class="primary" data-action="new">＋ New challenge</button>' : ''}</div>`;
}
function empty() {
  return `<section class="empty"><span class="empty-mark">Z</span><h2>Give your effort a direction.</h2><p>A clear goal. A date to aim for.<br>One small action at a time.</p><button class="primary" data-action="new">Create a challenge</button><div class="quick"><button data-template="pushups">3,000 pushups</button><button data-template="run">3 km a day</button></div></section>`;
}
function renderToday() {
  const active = challenges.filter((c) => c.start <= today() && c.end >= today());
  const due = active.filter((c) => stats(c).due > 0),
    done = active.filter((c) => stats(c).scheduledToday && stats(c).due <= 0);
  const total = active.filter((c) => stats(c).scheduledToday).length;
  const percentage = total ? Math.round((done.length / total) * 100) : 0;
  main.innerHTML =
    heading(
      new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }),
      'Make today<br><em>count.</em>',
      'Your challenge. Your deadline. Your next move.',
    ) +
    `<div class="today-layout"><section class="mission-hero"><div class="eyebrow">TODAY’S PULSE <span class="live-dot"></span></div><div class="orbit" style="--progress:${percentage}%"><div><strong>${due.length.toString().padStart(2, '0')}</strong><span>missions remaining</span></div></div><div class="hero-foot"><span>${done.length} of ${total} scheduled goals met</span><b>${percentage}%</b></div><div class="route-line"><i style="width:${percentage}%"></i></div><p>${!total ? 'Rest is part of the plan.' : due.length ? 'One focused effort moves the line.' : 'Today’s work is done. Enjoy the breathing room.'}</p><span class="orbit-decoration" aria-hidden="true">✦</span></section><section class="today-list"><div class="section-heading"><h2>Your next moves <span>${due.length}</span></h2><button class="text-button" data-nav="challenges">See all ↗</button></div>${!challenges.length ? empty() : due.length ? due.map(todayCard).join('') : `<section class="quiet-card"><span class="status-dot"></span><h3>${total ? 'You’ve earned the pause.' : 'No work scheduled today.'}</h3><p>${total ? 'All today’s targets are met.' : 'Your challenges are ready when your next session comes around.'}</p><button class="secondary" data-nav="challenges">View challenges</button></section>`}${done.length ? `<div class="section-heading small"><h3>Already in the bank</h3><span>${done.length} done</span></div>${done.map((c) => `<button class="done-row" data-detail="${esc(c.id)}"><span>✓</span>${esc(c.name)}<small>${fmt(stats(c).today)} ${esc(c.unit)}</small></button>`).join('')}` : ''}</section></div><div class="brand-footer">Built for your next small win. <b>by For The Wynne</b></div>`;
}
function todayCard(c) {
  const s = stats(c);
  return `<article class="mission-card"><div class="mission-top"><span class="category">${run(c) ? 'DISTANCE' : 'EFFORT'} / ${c.mode === 'total' ? 'FLEXIBLE' : 'STRICT'}</span><span class="badge ${s.status === 'Behind pace' ? 'behind' : ''}">${s.status}</span></div><button class="card-title" data-detail="${esc(c.id)}"><h3>${esc(c.name)}</h3></button><div class="today-amount"><strong>${fmt(roundUp(s.due, c.unit))}</strong><span>${esc(c.unit)}<small>remaining today</small></span></div>${s.capacityShortfall > 0 && c.capacity ? `<p class="plan-warning">Your remaining work won’t fit these limits. <button class="text-button" data-plan="${esc(c.id)}">Adjust plan</button></p>` : ''}<div class="mini-route"><span>${fmt(s.today)} logged today</span><span>by ${dateLabel(c.end)}</span></div><div class="track"><i style="width:${s.progress * 100}%"></i></div><div class="mission-actions"><button class="primary" data-quick="${esc(c.id)}">＋ ${fmt(quick(c))} ${esc(c.unit)}</button><button class="secondary" data-log="${esc(c.id)}">Log progress</button>${c.mode === 'total' ? `<button class="icon-button" data-plan="${esc(c.id)}" aria-label="Adjust plan">↗</button>` : ''}</div></article>`;
}
function card(c) {
  const s = stats(c),
    ended = c.end < today() && !s.completed;
  return `<article class="card"><div class="card-top"><span class="category">${c.mode === 'total' ? 'TOTAL GOAL' : 'SESSION GOAL'}</span><span class="badge ${s.status === 'Behind pace' ? 'behind' : ''}">${s.status}</span></div><button class="card-title" data-detail="${esc(c.id)}"><h3>${esc(c.name)}</h3><p>${dateRange(c)}</p></button><div class="progress-number"><strong>${fmt(c.mode === 'total' ? s.total : s.hitDays)} <small>/ ${fmt(c.mode === 'total' ? s.target : s.required)} ${c.mode === 'total' ? esc(c.unit) : 'sessions'}</small></strong><span>${Math.floor(s.progress * 100)}%</span></div><div class="track"><i style="width:${s.progress * 100}%"></i></div><p class="schedule-caption">${scheduleLabel(c)}</p>${c.link ? `<p class="linked-caption">↗ ${esc(c.link.label || linkKinds[c.link.kind])}</p>` : ''}<div class="card-stats"><div><small>${ended ? 'Still remaining' : c.mode === 'total' ? 'Remaining today' : 'Missed sessions'}</small><b>${c.mode === 'total' ? fmt(ended ? s.remaining : roundUp(s.due, c.unit)) + ' ' + esc(c.unit) : ended ? s.required - s.hitDays : s.missed}${c.mode === 'daily' && ended ? ' sessions' : ''}</b></div><div><small>${ended ? 'Deadline passed' : 'Scheduled days left'}</small><b>${ended ? dateLabel(c.end) : s.remainingDays}</b></div></div>${s.capacityShortfall > 0 && c.capacity && !ended ? '<p class="plan-warning">Your remaining work no longer fits your limits. Adjust the plan.</p>' : ''}<div class="mission-actions"><button class="secondary" ${ended && c.mode === 'total' ? `data-plan="${esc(c.id)}"` : `data-log="${esc(c.id)}"`}>${ended && c.mode === 'total' ? 'Extend deadline' : '＋ Log progress'}</button><button class="text-button" data-repeat="${esc(c.id)}">Repeat ↗</button></div></article>`;
}
function renderChallenges() {
  const shown = challenges.filter(
    (c) =>
      filter === 'all' ||
      (filter === 'active' && c.end >= today() && !stats(c).completed) ||
      (filter === 'finished' && (c.end < today() || stats(c).completed)),
  );
  main.innerHTML =
    heading(
      'THE BIGGER PICTURE',
      'Choose your<br><em>next chapter.</em>',
      'A place for the things you want to finish.',
    ) +
    `<div class="section-heading"><h2>Your challenges <span>${challenges.length}</span></h2><div class="tabs" role="group" aria-label="Filter challenges">${[
      ['active', 'Active'],
      ['finished', 'Finished'],
      ['all', 'All'],
    ]
      .map(
        ([id, label]) =>
          `<button data-filter="${id}" class="${filter === id ? 'selected' : ''}">${label}</button>`,
      )
      .join(
        '',
      )}</div></div><div class="cards">${shown.map(card).join('') || (!challenges.length ? empty() : '<div class="empty"><h2>A little room for what’s next.</h2><p>Try another filter, or create a challenge.</p></div>')}</div>`;
}
function challengeForm(id = null, template = null) {
  const c = challenges.find((c) => c.id === id),
    now = today();
  const d = c || {
    name: template === 'pushups' ? '3,000 pushups' : template === 'run' ? '3 km every day' : '',
    goal: template === 'pushups' ? 3000 : template === 'run' ? 3 : '',
    unit: template === 'run' ? 'km' : template === 'pushups' ? 'reps' : '',
    mode: template === 'run' ? 'daily' : 'total',
    start: now,
    end: monthEnd(now),
  };
  open(`${title(c ? 'Edit challenge' : 'Set your direction')}<form id="challenge-form"><label for="name">Challenge name</label><input id="name" name="name" maxlength="80" required placeholder="${esc(nextChallengePlaceholder())}" value="${esc(d.name)}"><label for="mode">What would you like to achieve?</label><select id="mode" name="mode"><option value="total" ${d.mode === 'total' ? 'selected' : ''}>A total by a deadline</option><option value="daily" ${d.mode === 'daily' ? 'selected' : ''}>A target each session</option></select><p class="help" id="mode-help">${d.mode === 'daily' ? 'Each target day counts separately. Extra effort cannot replace a missed day.' : 'Log whenever you can. Zelo adjusts the remaining work across your scheduled days.'}</p><div class="row"><div><label for="goal">${d.mode === 'daily' ? 'Target per session' : 'Total target'}</label><input id="goal" name="goal" type="number" min="0.01" step="any" max="1000000000" required value="${d.goal}"></div><div><label for="unit">Unit</label><input id="unit" name="unit" maxlength="20" required placeholder="reps, km, pages" value="${esc(d.unit)}"></div></div><div class="row"><div><label for="start">Start date</label><input id="start" name="start" type="date" required value="${d.start}"></div><div><label for="end">End date</label><input id="end" name="end" type="date" required value="${d.end}"></div></div>
 <details class="options-panel" id="schedule-options"><summary>Schedule & reminders <span>Optional</span></summary><fieldset><legend>Scheduled days</legend><div class="day-picker">${[1, 2, 3, 4, 5, 6, 0].map((n) => `<label><input type="checkbox" name="days" value="${n}" ${trainingDays(d).includes(n) ? 'checked' : ''}><span>${weekdays[n]}</span></label>`).join('')}</div></fieldset><div id="weekly-wrap" ${d.mode !== 'daily' ? 'hidden' : ''}><label for="weekly">Sessions per week</label><select id="weekly" name="weekly">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}" ${(d.schedule?.weekly || 7) === n ? 'selected' : ''}>${n}</option>`).join('')}</select><p class="help">Meet your quota on any selected scheduled days. Weeks run Monday–Sunday; partial weeks need only the available days.</p></div><div id="capacity-wrap" ${d.mode !== 'total' ? 'hidden' : ''}><label class="check-label"><input id="capacity-enabled" name="capacity" type="checkbox" ${d.capacity ? 'checked' : ''}> Limit how much I plan for a day</label><div id="capacity-fields" ${!d.capacity ? 'hidden' : ''}><div class="row"><div><label for="weekday-limit">Weekday maximum</label><input id="weekday-limit" name="weekdayLimit" type="number" min="0.01" max="1000000000" step="any" value="${d.capacity?.weekday || 100}"></div><div><label for="weekend-limit">Weekend maximum</label><input id="weekend-limit" name="weekendLimit" type="number" min="0.01" max="1000000000" step="any" value="${d.capacity?.weekend || 200}"></div></div><p class="help">In your chosen unit. These cap your planned targets, not what you’re allowed to log. Rest days are excluded.</p></div></div><label for="quickAdd">Quick-add amount</label><input id="quickAdd" name="quickAdd" type="number" min="0.01" max="1000000000" step="any" required value="${quick(d)}"><label class="check-label"><input id="reminder-enabled" type="checkbox" name="reminder" ${d.reminder?.enabled ? 'checked' : ''}> Remind me when work remains</label><div id="reminder-fields" ${!d.reminder?.enabled ? 'hidden' : ''}><label for="reminderTime">Reminder around</label><input id="reminderTime" name="reminderTime" type="time" value="${d.reminder?.time || '18:00'}"><p class="help">Cheeky reminders with your challenge name and what’s left today. Only on scheduled days with work remaining. Android may delay delivery to save battery.</p></div></details><details class="options-panel" id="link-options" ${d.link ? 'open' : ''}><summary>Link an event or challenge <span>Optional</span></summary><label class="check-label"><input id="link-enabled" name="linkEnabled" type="checkbox" ${d.link ? 'checked' : ''}> Connect to a page online</label><div id="link-fields" ${!d.link ? 'hidden' : ''}><label for="link-kind">Page type</label><select id="link-kind" name="linkKind">${Object.entries(
   linkKinds,
 )
   .map(
     ([key, label]) =>
       `<option value="${key}" ${(d.link?.kind || 'online') === key ? 'selected' : ''}>${label}</option>`,
   )
   .join(
     '',
   )}</select><label for="link-name">Event or challenge name (optional)</label><input id="link-name" name="linkName" maxlength="80" placeholder="e.g. Community fundraiser" value="${esc(d.link?.label || '')}"><label for="link-url">Page address</label><input id="link-url" name="linkUrl" type="text" inputmode="url" autocapitalize="none" spellcheck="false" maxlength="2048" placeholder="https://…" value="${esc(d.link?.url || '')}"><p class="help">The page opens in your browser. Zelo tracks your progress here; event registration and fundraising stay on the linked site.</p></div></details><div id="goal-preview" class="help" aria-live="polite"></div><p class="error" id="form-error" role="alert"></p><button class="primary full" type="submit">${c ? 'Save changes' : 'Create challenge'}</button></form>`);
  const form = $('#challenge-form');
  const draft = () => {
    const f = new FormData(form),
      ds = f.getAll('days').map(Number);
    return {
      ...c,
      id: c?.id || 'preview',
      name: f.get('name').trim() || 'Your challenge',
      mode: f.get('mode'),
      goal: Number(f.get('goal')),
      unit: f.get('unit').trim() || 'units',
      start: f.get('start'),
      end: f.get('end'),
      schedule: {
        days: ds,
        weekly: f.get('mode') === 'daily' ? Number(f.get('weekly')) : ds.length,
      },
      capacity:
        f.get('mode') === 'total' && f.has('capacity')
          ? { weekday: Number(f.get('weekdayLimit')), weekend: Number(f.get('weekendLimit')) }
          : undefined,
      link: f.has('linkEnabled')
        ? challengeLink(f.get('linkKind'), f.get('linkName'), f.get('linkUrl'))
        : undefined,
      quickAdd: Number(f.get('quickAdd')),
      reminder: { enabled: f.has('reminder'), time: f.get('reminderTime') || '18:00' },
      logs: c?.logs || [],
    };
  };
  const update = () => {
    $('#form-error').textContent = '';
    $('#link-fields').hidden = !$('#link-enabled').checked;
    const daily = $('#mode').value === 'daily';
    $('#weekly-wrap').hidden = !daily;
    $('#capacity-wrap').hidden = daily;
    $('#capacity-fields').hidden = !$('#capacity-enabled').checked;
    $('#reminder-fields').hidden = !$('#reminder-enabled').checked;
    const count = form.querySelectorAll('[name="days"]:checked').length;
    const options = $('#weekly').options;
    for (const option of options) option.disabled = Number(option.value) > count;
    if (Number($('#weekly').value) > count && count) $('#weekly').value = String(count);
    $('label[for="goal"]').textContent = daily ? 'Target per session' : 'Total target';
    $('#mode-help').textContent = daily
      ? 'Each target day counts separately. Extra effort cannot replace a missed day.'
      : 'Log whenever you can. Zelo adjusts remaining work across your scheduled days.';
    try {
      const next = validateChallenge(draft()),
        st = stats(next);
      $('#goal-preview').className =
        st.capacityShortfall && next.capacity ? 'plan-warning' : 'help';
      $('#goal-preview').textContent =
        st.capacityShortfall && next.capacity
          ? `${fmt(roundUp(st.capacityShortfall, next.unit))} ${next.unit} won’t fit within your limits. Extend the end date or increase your limits.`
          : next.mode === 'total'
            ? `${st.remainingDays} scheduled days left · ${fmt(roundUp(st.due, next.unit))} ${next.unit} remaining today${st.scheduledToday ? '' : ' (rest day)'}.`
            : `${st.required} target sessions across this challenge.`;
    } catch (e) {
      $('#goal-preview').textContent = '';
    }
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
  form.onsubmit = (e) => {
    e.preventDefault();
    try {
      const next = validateChallenge({
        ...draft(),
        id: c?.id || uid(),
        name: new FormData(form).get('name').trim(),
      });
      const st = stats(next);
      if (next.capacity && st.capacityShortfall > 0)
        throw Error(
          `This deadline is ${fmt(roundUp(st.capacityShortfall, next.unit))} ${next.unit} beyond your limits. Extend the date or increase the limits before saving.`,
        );
      if (persist(c ? challenges.map((x) => (x.id === c.id ? next : x)) : [...challenges, next])) {
        if (next.reminder.enabled) window.StrideAndroid?.requestNotifications();
        close();
        view = 'challenges';
        filter = 'active';
        render();
        toast(c ? 'Challenge updated.' : 'Your next chapter starts here.');
      }
    } catch (err) {
      $('#form-error').textContent = err.message;
      $('#form-error').scrollIntoView({ block: 'nearest' });
    }
  };
}
function localTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}
function saveLog(c, amount, date, note = '', id = null, time = localTime()) {
  if (date > today()) throw Error('Choose today or an earlier date for new or edited progress.');
  const entry = { ...c.logs.find((l) => l.id === id), id: id || uid(), amount, date, time, note };
  const exists = id && c.logs.some((l) => l.id === id);
  const next = {
    ...c,
    logs: exists ? c.logs.map((l) => (l.id === id ? entry : l)) : [...c.logs, entry],
  };
  validateChallenge(next);
  const wasComplete = stats(c).completed;
  const saved = persist(challenges.map((x) => (x.id === c.id ? next : x)));
  // Callers close the dialog and re-render synchronously, so celebrate right after.
  if (saved && !wasComplete && stats(next).completed) setTimeout(() => celebrate(c.id), 0);
  return saved;
}
function celebrate(id) {
  const c = challenges.find((x) => x.id === id);
  if (!c) return;
  document.querySelector('.celebration')?.remove();
  const s = stats(c),
    daily = c.mode !== 'total',
    finalValue = daily ? s.hitDays : s.total,
    days = new Set(c.logs.map((l) => l.date)).size,
    reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'celebration';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', `Challenge complete: ${c.name}`);
  el.innerHTML = `<canvas aria-hidden="true"></canvas><div class="celebration-card"><div class="celebration-rays" aria-hidden="true"></div><div class="celebration-trophy" aria-hidden="true">🏆</div><div class="celebration-eyebrow">CHALLENGE COMPLETE</div><h2>${esc(c.name)}</h2><div class="celebration-number"><strong>0</strong><small>${daily ? 'sessions' : esc(c.unit)}</small></div><div class="celebration-stats"><span><b>${days}</b> active ${days === 1 ? 'day' : 'days'}</span><span><b>${c.logs.length}</b> ${c.logs.length === 1 ? 'entry' : 'entries'}</span><span><b>${s.streak}</b> streak</span></div><p>You said you would. You did. That’s who you are now.</p><button class="primary full" data-celebrate-share>Share your win ↗</button><button class="text-button" data-celebrate-close>Keep going</button></div>`;
  document.body.append(el);
  const finish = () => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 300);
  };
  el.querySelector('[data-celebrate-close]').onclick = finish;
  el.querySelector('[data-celebrate-share]').onclick = () => {
    finish();
    shareChallenge(id);
  };
  el.querySelector('[data-celebrate-share]').focus();
  navigator.vibrate?.([40, 70, 40, 70, 40, 120, 220]);
  // Count the headline number up.
  const num = el.querySelector('.celebration-number strong');
  const t0 = performance.now(),
    dur = reduce ? 0 : 1400;
  (function tick(t) {
    const p = dur ? Math.min(1, (t - t0) / dur) : 1;
    num.textContent = fmt(Math.round(finalValue * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(tick);
    else num.textContent = fmt(finalValue);
  })(t0);
  if (!reduce) confetti(el.querySelector('canvas'));
}
function confetti(canvas) {
  const ctx = canvas.getContext('2d'),
    dpr = devicePixelRatio || 1,
    colors = ['#7c3aed', '#a78bfa', '#ff2d87', '#4338ca', '#fbbf24', '#f4f5ff', '#34d399'];
  const W = innerWidth,
    H = innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  const parts = [];
  const burst = (x, y, n, angle, spread, speed) => {
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread,
        v = speed * (0.55 + Math.random() * 0.6);
      parts.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        w: 6 + Math.random() * 6,
        h: 8 + Math.random() * 10,
        r: Math.random() * 6.3,
        vr: (Math.random() - 0.5) * 0.4,
        c: colors[(Math.random() * colors.length) | 0],
        round: Math.random() < 0.25,
        life: 0,
      });
    }
  };
  const up = -Math.PI / 2;
  burst(W / 2, H * 0.42, 160, up, Math.PI * 2, 15);
  setTimeout(() => {
    burst(0, H, 110, up + 0.55, 0.7, 24);
    burst(W, H, 110, up - 0.55, 0.7, 24);
  }, 250);
  setTimeout(() => burst(W / 2, H, 140, up, 0.9, 26), 900);
  let last = performance.now();
  const born = last;
  (function frame(t) {
    if (!canvas.isConnected) return;
    const dt = Math.min(2, (t - last) / 16.7);
    last = t;
    ctx.clearRect(0, 0, W, H);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.vy += 0.35 * dt;
      p.vx *= Math.pow(0.985, dt);
      p.vy *= Math.pow(0.985, dt);
      p.x += p.vx * dt + Math.sin(p.life / 8) * 0.6;
      p.y += p.vy * dt;
      p.r += p.vr * dt;
      p.life += dt;
      if (p.y > H + 40 || p.life > 400) {
        parts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      if (p.round) {
        ctx.beginPath();
        ctx.arc(0, 0, p.w / 2, 0, 6.3);
        ctx.fill();
      } else {
        // Flip by squashing on one axis to fake a 3D tumble.
        ctx.scale(1, Math.cos(p.life / 5));
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
    if (parts.length || t - born < 1500) requestAnimationFrame(frame);
  })(last);
}
function quickLog(id) {
  const c = challenges.find((c) => c.id === id);
  try {
    if (!c || today() < c.start || today() > c.end)
      throw Error('This challenge is outside its date range.');
    const entryId = uid(),
      amount = quick(c),
      date = today();
    if (saveLog(c, amount, date, 'Quick add', entryId)) {
      render();
      toast(`Added ${fmt(amount)} ${c.unit}.`, () => {
        const current = challenges.find((x) => x.id === id),
          entry = current?.logs.find((l) => l.id === entryId);
        if (
          !entry ||
          entry.amount !== amount ||
          entry.date !== date ||
          entry.note !== 'Quick add'
        ) {
          toast('This entry changed. You can edit it in Activity.');
          return;
        }
        if (
          persist(
            challenges.map((x) =>
              x.id === id ? { ...x, logs: x.logs.filter((l) => l.id !== entryId) } : x,
            ),
          )
        ) {
          render();
          toast('Quick add undone.');
        }
      });
    }
  } catch (e) {
    toast(e.message);
  }
}
function logForm(id, logId = null) {
  const c = challenges.find((c) => c.id === id);
  if (!c) return;
  const l = c.logs.find((l) => l.id === logId);
  if (c.start > today()) {
    toast('This challenge hasn’t started yet.');
    return;
  }
  const max = c.end < today() ? c.end : today();
  open(
    `${title(l ? 'Edit your effort' : 'Put it on the board.')}<p>${esc(c.name)}</p><form id="log-form"><label for="amount">How many ${esc(c.unit)}?</label><input id="amount" name="amount" type="number" step="any" min="0.01" max="1000000000" inputmode="decimal" required value="${l?.amount || ''}" autofocus><div class="quick">${(run(c) ? [1, 3, 5] : [10, 25, 50]).map((n) => `<button type="button" data-add="${n}">+${n}</button>`).join('')}</div><label for="date">Date</label><input id="date" name="date" type="date" min="${c.start}" max="${max}" value="${l?.date || max}" required><label for="time">Time</label><input id="time" name="time" type="time" value="${l ? l.time || '' : localTime()}" ${l ? '' : 'required'}><p class="help">Local time of the effort. Older entries can leave this blank if unknown.</p><label for="note">A note (optional)</label><textarea id="note" name="note" maxlength="500" rows="2">${esc(l?.note || '')}</textarea><p class="error" id="form-error" role="alert"></p><button class="primary full" type="submit">${l ? 'Save changes' : 'Save progress'}</button></form>`,
  );
  const logDraft = $('#log-form');
  logDraft.dataset.challengeId = c.id;
  logDraft.dataset.followsToday = l ? 'false' : 'true';
  const keepChosenDate = () => {
    logDraft.dataset.followsToday = 'false';
  };
  $('#date').addEventListener('input', keepChosenDate);
  $('#date').addEventListener('change', keepChosenDate);
  $('#log-form').onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      if (
        saveLog(
          c,
          Number(f.get('amount')),
          f.get('date'),
          f.get('note').trim(),
          l?.id,
          f.get('time') || (l ? null : localTime()),
        )
      ) {
        close();
        render();
        toast('Progress saved. That effort counts.');
      }
    } catch (err) {
      $('#form-error').textContent = err.message;
    }
  };
}
function planForm(id) {
  const c = challenges.find((c) => c.id === id);
  if (!c || c.mode !== 'total') return;
  open(
    `${title('Find a plan that fits.')}<p>See exactly what changes before you save.</p><div class="plan-options"><button class="secondary" id="spread">Keep current deadline</button><button class="secondary" id="extend">${c.capacity ? 'Find a date within my limits' : 'Find a date at my original pace'}</button></div><label for="plan-end">Preview deadline</label><input id="plan-end" type="date" min="${[today(), c.start, ...c.logs.map((l) => l.date)].sort().at(-1)}" value="${c.end}"><div id="plan-preview" aria-live="polite"></div><p class="error" id="form-error" role="alert"></p><button class="primary full" id="save-plan">Confirm this plan</button>`,
  );
  let preview;
  const update = () => {
    try {
      preview = catchup(c, $('#plan-end').value);
      const future = preview.future.filter((p) => p.amount > 0);
      $('#plan-preview').innerHTML =
        `<div class="plan-preview"><span class="category">LEFT TODAY</span><strong>${fmt(preview.todayRemaining)} <small>${esc(c.unit)}${scheduled({ ...c, end: preview.end }, today()) ? '' : ' · rest day'}</small></strong><p>${fmt(preview.remaining)} ${esc(c.unit)} remaining in total · deadline ${dateLabel(preview.end)}.</p>${
          future.length
            ? `<details class="options-panel" open><summary>Upcoming targets</summary><div class="target-list">${future
                .slice(0, 7)
                .map(
                  (p) =>
                    `<div><span>${dateLabel(p.date)}</span><b>${fmt(p.amount)} ${esc(c.unit)}</b></div>`,
                )
                .join(
                  '',
                )}</div>${future.length > 7 ? `<p class="help">Plus ${future.length - 7} later scheduled days. Targets adjust after each day’s actual progress.</p>` : ''}</details>`
            : '<p class="help">No later scheduled days in this plan.</p>'
        }${preview.shortfall ? `<p class="plan-warning">${fmt(roundUp(preview.shortfall, c.unit))} ${esc(c.unit)} won’t fit within your limits. Choose a later date.</p>` : ''}</div>`;
      $('#form-error').textContent = '';
      $('#save-plan').disabled = preview.shortfall > 0;
    } catch (e) {
      preview = null;
      $('#form-error').textContent = e.message;
      $('#save-plan').disabled = true;
    }
  };
  $('#plan-end').oninput = update;
  $('#spread').onclick = () => {
    $('#plan-end').value = c.end;
    update();
  };
  $('#extend').onclick = () => {
    $('#plan-end').value = suggestedDeadline(c);
    update();
  };
  $('#save-plan').onclick = () => {
    if (!preview || preview.shortfall) return;
    const next = {
      ...c,
      end: preview.end,
      adjustments: [
        ...(c.adjustments || []),
        { date: today(), oldEnd: c.end, end: preview.end, perSession: preview.perSession },
      ],
    };
    if (persist(challenges.map((x) => (x.id === c.id ? next : x)))) {
      close();
      render();
      toast('Plan saved. Today’s target matches your preview.');
    }
  };
  update();
}
function repeatForm(id) {
  const c = challenges.find((c) => c.id === id),
    baseStart = c.end >= today() ? addDays(c.end, 1) : today();
  const monthly = c.start.endsWith('-01') && c.end === monthEnd(c.start),
    start = monthly && !baseStart.endsWith('-01') ? addDays(monthEnd(baseStart), 1) : baseStart;
  open(
    `${title('Start a fresh chapter.')}<p>Keep your goal and settings. Your old logs stay with the original challenge.</p><label for="repeat-kind">Repeat for</label><select id="repeat-kind"><option value="month" ${monthly ? 'selected' : ''}>A calendar month</option><option value="duration" ${!monthly ? 'selected' : ''}>The same number of days (${daysBetween(c.start, c.end)})</option></select><label for="repeat-start">New start date</label><input id="repeat-start" type="date" value="${start}"><p class="help" id="repeat-dates"></p>${c.link ? `<label class="check-label"><input id="repeat-link" type="checkbox"> Keep the linked page</label><p class="help">${esc(c.link.label || new URL(c.link.url).hostname)} · leave this off if the event is for the old dates.</p>` : ''}<p class="help">Reminders start off. You can switch them on in the new challenge.</p><p class="error" id="form-error" role="alert"></p><button class="primary full" id="confirm-repeat">Create repeat</button>`,
  );
  const draft = () => {
    const date = $('#repeat-start').value;
    if ($('#repeat-kind').value === 'month' && date && !date.endsWith('-01'))
      throw Error('Start on the 1st for a full calendar month, or choose the same number of days.');
    return validateChallenge({
      ...repeatChallenge(c, date, 'preview', $('#repeat-kind').value),
      link: $('#repeat-link')?.checked ? c.link : undefined,
    });
  };
  const update = () => {
    try {
      const r = draft();
      $('#repeat-dates').textContent = `${dateRange(r)} · ${daysBetween(r.start, r.end)} days`;
      $('#form-error').textContent = '';
      $('#confirm-repeat').disabled = false;
    } catch (e) {
      $('#form-error').textContent = e.message;
      $('#confirm-repeat').disabled = true;
    }
  };
  $('#repeat-kind').onchange = () => {
    if ($('#repeat-kind').value === 'month' && !$('#repeat-start').value.endsWith('-01'))
      $('#repeat-start').value = addDays(monthEnd($('#repeat-start').value || today()), 1);
    update();
  };
  $('#repeat-start').oninput = update;
  $('#confirm-repeat').onclick = () => {
    try {
      const next = { ...draft(), id: uid() };
      if (persist([...challenges, next])) {
        selected = next.id;
        close();
        render();
        toast('Fresh chapter. Same ambition.');
      }
    } catch (e) {
      $('#form-error').textContent = e.message;
    }
  };
  update();
}
function activityRows(items) {
  return (
    items
      .map(
        (l) =>
          `<div class="activity-row"><span class="log-marker">${run(l.challenge) ? '↗' : '+'}</span><div class="activity-text"><b>${esc(l.challenge.name)}</b><p>${dateLabel(l.date)} ${l.date.slice(0, 4)} · ${l.time ? esc(l.time) : 'Time not recorded'}${l.note ? ' · ' + esc(l.note) : ''}</p></div><span class="activity-amount">+${fmt(l.amount)} <small>${esc(l.challenge.unit)}</small></span><button class="text-button" data-edit-log="${esc(l.id)}" data-cid="${esc(l.challenge.id)}" aria-label="Edit log">Edit</button><button class="text-button danger" data-delete-log="${esc(l.id)}" data-cid="${esc(l.challenge.id)}" aria-label="Delete log">×</button></div>`,
      )
      .join('') ||
    '<div class="quiet-card"><h3>Your effort belongs here.</h3><p>Add your first log to start your story.</p></div>'
  );
}
function graph(c) {
  const points = chartPoints(c),
    s = stats(c);
  let values = points;
  if (points.length > 180) {
    const stride = Math.ceil(points.length / 180);
    values = points.filter((p, i) => i % stride === 0 || i === points.length - 1);
  }
  const max = Math.max(1, s.target, ...points.map((p) => Math.max(p.planned, p.actual || 0)));
  const xy = (p, v) =>
    `${30 + ((dayNumber(p.date) - dayNumber(c.start)) / Math.max(1, daysBetween(c.start, c.end) - 1)) * 540},${170 - (v / max) * 145}`;
  const actual = values.filter((p) => p.actual !== null);
  return `<div class="progress-chart"><div class="chart-legend"><span><i></i>Actual effort</span><span><i class="planned"></i>Planned effort${c.mode === 'daily' && c.schedule?.weekly < trainingDays(c).length ? ' (eligible days)' : ''}</span></div><svg viewBox="0 0 600 205" role="img" aria-label="Cumulative actual versus planned effort, in ${esc(c.unit)}"><path d="M30 25V170H570" fill="none" stroke="var(--line)"/><path d="M30 97H570 M30 25H570" stroke="var(--line)" stroke-dasharray="3 6"/><polyline points="${points.length === 1 ? '30,170 ' : ''}${values.map((p) => xy(p, p.planned)).join(' ')}" fill="none" stroke="#9894b6" stroke-width="2" stroke-dasharray="5 6"/><polyline points="${actual.map((p) => xy(p, p.actual)).join(' ')}" fill="none" stroke="#A78BFA" stroke-width="3" stroke-linejoin="round"/>${actual.length ? `<circle cx="${xy(actual.at(-1), actual.at(-1).actual).split(',')[0]}" cy="${xy(actual.at(-1), actual.at(-1).actual).split(',')[1]}" r="4" fill="#FF2D87"/>` : ''}<text x="30" y="196">${dateLabel(c.start)}</text><text x="570" y="196" text-anchor="end">${dateLabel(c.end)}</text></svg></div>`;
}
function linkedPage(c) {
  if (!c.link) return '';
  const url = new URL(c.link.url);
  return `<aside class="linked-page" aria-label="Linked event or challenge"><div><span class="category">${esc(linkKinds[c.link.kind])}</span><h3>${esc(c.link.label || url.hostname)}</h3><p>${esc(url.hostname)}</p></div><a class="secondary" href="${esc(c.link.url)}" target="_blank" rel="noopener noreferrer" data-external="${esc(c.link.url)}">Open page <span aria-hidden="true">↗</span></a></aside>`;
}
function detail() {
  const c = challenges.find((x) => x.id === selected);
  if (!c) {
    selected = null;
    return render();
  }
  const s = stats(c),
    daily = c.mode === 'daily',
    targets = originalTargets(c);
  const cal = [];
  const start = Math.max(dayNumber(c.start), Math.min(dayNumber(today()), dayNumber(c.end)) - 27);
  for (let n = start; n <= Math.min(dayNumber(c.end), start + 34); n++) {
    const d = fromDay(n),
      value = s.byDay[d] || 0;
    cal.push(
      `<div class="day ${!scheduled(c, d) ? 'rest' : value + 1e-9 >= (daily ? c.goal : targets[d]) ? 'hit' : value ? 'partial' : ''} ${d > today() ? 'future' : ''}" title="${d}: ${fmt(value)} ${esc(c.unit)}${!scheduled(c, d) ? ' (rest day)' : ''}">${dateLabel(d)}</div>`,
    );
  }
  const family = challenges.filter(
    (x) => (x.seriesId || x.id) === (c.seriesId || c.id) && x.unit === c.unit && x.mode === c.mode,
  );
  const personalBest = Math.max(0, ...family.flatMap((x) => Object.values(stats(x).byDay)));
  main.innerHTML = `<button class="back" data-action="back">← Your challenges</button><div class="detail-head"><div><div class="eyebrow">${daily ? 'STRICT SESSIONS' : 'FLEXIBLE TOTAL'} / ${s.status}</div><h1>${esc(c.name)}</h1><p>${dateRange(c)} · ${scheduleLabel(c)}</p></div><button class="secondary" data-edit="${esc(c.id)}">Edit</button></div>${linkedPage(c)}<div class="detail-layout"><section class="card feature-card"><div class="category">${daily ? 'SESSIONS ACHIEVED' : 'YOUR PROGRESS'}</div><div class="progress-number"><strong>${fmt(daily ? s.hitDays : s.total)} <small>/ ${fmt(daily ? s.required : s.target)} ${daily ? 'sessions' : esc(c.unit)}</small></strong><span>${Math.floor(s.progress * 100)}%</span></div><div class="track"><i style="width:${s.progress * 100}%"></i></div>${graph(c)}<p class="forecast">${s.completed ? '✓ Goal complete. You made it.' : daily ? `${s.hitDays} of ${s.required} required sessions met · ${s.missed} missed. Extra work doesn’t replace missed sessions.` : s.forecast ? `At your current pace, estimated finish: <b>${dateLabel(s.forecast)} ${s.forecast.slice(0, 4)}</b>.` : 'Log your first effort to see a finish forecast.'}</p><p class="help">${daily ? 'The chart shows total effort. Target days are counted separately.' : 'Forecast uses average effort per elapsed scheduled day, including today. It is an estimate, not a promised finish date.'}</p></section><div class="detail-grid"><div class="stat-box"><small>Remaining today</small><strong>${fmt(roundUp(s.due, c.unit))}</strong><small>${esc(c.unit)}${!s.scheduledToday ? ' · rest day' : s.weekDone ? ' · weekly quota met' : ''}</small></div><div class="stat-box"><small>${daily ? 'Missed sessions' : 'Still remaining'}</small><strong>${daily ? s.missed : fmt(s.remaining)}</strong><small>${daily ? 'Strict targets stay honest' : esc(c.unit) + (c.end < today() ? ' · deadline passed' : ' · total goal')}</small></div><div class="stat-box"><small>Current streak</small><strong>${s.streak}</strong><small>Scheduled days meeting original pace</small></div><div class="stat-box"><small>Daily average</small><strong>${fmt(s.average)}</strong><small>${esc(c.unit)} / elapsed scheduled day</small></div></div></div>${s.capacityShortfall > 0 && c.capacity && c.end >= today() ? '<p class="plan-warning">This deadline no longer fits your limits. Adjust the plan to choose a later date.</p>' : ''}<div class="detail-actions"><button class="primary" data-log="${esc(c.id)}">＋ Log progress</button>${!daily ? `<button class="secondary" data-plan="${esc(c.id)}">Adjust plan ↗</button>` : ''}<button class="secondary" data-repeat="${esc(c.id)}">Repeat challenge</button><button class="secondary" data-share="${esc(c.id)}">${s.completed ? 'Share your win ↗' : 'Share progress ↗'}</button></div><div class="toolbar"><h2>Your consistency</h2><span>${cal.length} days shown</span></div><p class="help">Violet = target met · outlined = rest day. ${daily ? 'Weekly quotas can be met on any selected scheduled days.' : 'Daily markers use your original pace.'}</p><div class="calendar">${cal.join('')}</div><div class="toolbar"><h2>Your personal benchmark</h2><span>${family.length} ${family.length === 1 ? 'chapter' : 'chapters'}</span></div><div class="comparison"><div><span class="category">BEST SINGLE DAY</span><strong>${fmt(personalBest)} <small>${esc(c.unit)}</small></strong></div><div><span class="category">THIS CHAPTER</span><strong>${fmt(s.total)} <small>${esc(c.unit)} so far</small></strong></div></div>${family.length > 1 ? `<div class="table-wrap"><table><thead><tr><th>Chapter</th><th>Total ${esc(c.unit)}</th><th>Progress</th><th>Active days</th></tr></thead><tbody>${family.map((x) => `<tr><td><button class="text-button" data-detail="${esc(x.id)}">${dateRange(x)}</button></td><td>${fmt(stats(x).total)}</td><td>${Math.floor(stats(x).progress * 100)}%</td><td>${new Set(x.logs.map((l) => l.date)).size}</td></tr>`).join('')}</tbody></table></div>` : ''}<div class="toolbar"><h2>Activity log</h2><span>${c.logs.length} entries</span></div>${activityRows(logs().filter((l) => l.challenge.id === c.id))}${c.adjustments?.length ? `<div class="toolbar"><h2>Plan history</h2></div>${c.adjustments.map((a) => `<p class="help">${dateLabel(a.date)} · ${dateLabel(a.oldEnd)} → ${dateLabel(a.end)} · ${fmt(a.perSession)} ${esc(c.unit)} / scheduled day at revision</p>`).join('')}` : ''}<div class="brand-footer"><button class="text-button danger" data-delete-challenge="${esc(c.id)}">Delete challenge</button><b>by For The Wynne</b></div>`;
}
// Kept outside the render so a forced re-render (e.g. the window regaining focus when
// Android's native <select> picker closes) does not reset the chosen filter.
let activityChallenge = '';
function activity() {
  if (activityChallenge && !challenges.some((c) => c.id === activityChallenge))
    activityChallenge = '';
  const shown = () =>
    logs().filter((l) => !activityChallenge || l.challenge.id === activityChallenge);
  main.innerHTML =
    heading(
      'THE EFFORT BEHIND THE PROGRESS',
      'Your work,<br><em>recorded.</em>',
      'Every small action has a place here.',
      false,
    ) +
    `<div class="toolbar"><h2>Activity log</h2><select id="activity-filter" aria-label="Filter activity"><option value="">All challenges</option>${challenges.map((c) => `<option value="${esc(c.id)}"${c.id === activityChallenge ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div><div id="activity-list">${activityRows(shown())}</div>`;
  $('#activity-filter').onchange = (e) => {
    activityChallenge = e.target.value;
    $('#activity-list').innerHTML = activityRows(shown());
  };
}
function timeOfDayInsights() {
  const periods = [
    ['Morning', '06:00–11:59', 6, 12],
    ['Afternoon', '12:00–17:59', 12, 18],
    ['Evening', '18:00–23:59', 18, 24],
    ['Night', '00:00–05:59', 0, 6],
  ];
  return `<section class="card" id="time-of-day-insights"><h2>Effort by time of day</h2><p class="help">All logged effort through today, grouped by the local time recorded for each entry.</p>${
    challenges
      .map((c) => {
        const entries = c.logs.filter((l) => l.date <= today());
        const totals = periods.map(([, , start, end]) =>
          entries
            .filter(
              (l) =>
                l.time && Number(l.time.slice(0, 2)) >= start && Number(l.time.slice(0, 2)) < end,
            )
            .reduce((sum, l) => sum + l.amount, 0),
        );
        const max = Math.max(1, ...totals);
        const unknown = entries.filter((l) => !l.time);
        return `<h3>${esc(c.name)}</h3><p class="help">${esc(c.unit)}</p><div class="bar-chart">${periods.map(([label, range], i) => `<div class="bar-group"><small>${fmt(totals[i])}</small><div class="bar" style="height:${(totals[i] / max) * 110}px"></div><small>${label}</small><small>${range}</small></div>`).join('')}</div>${unknown.length ? `<p class="help">Time not recorded: ${fmt(unknown.reduce((sum, l) => sum + l.amount, 0))} ${esc(c.unit)} across ${unknown.length} entries. Add times in Activity to include them.</p>` : ''}`;
      })
      .join('') || '<p>Log effort with a time to see your pattern.</p>'
  }</section>`;
}
function insights() {
  const entries = logs(),
    activeDays = new Set(entries.map((l) => l.date));
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today(), i - 6);
    return { date: d, count: entries.filter((l) => l.date === d).length };
  });
  const max = Math.max(1, ...week.map((d) => d.count));
  main.innerHTML =
    heading(
      'TAKE THE LONG VIEW',
      'Effort leaves<br><em>a trail.</em>',
      'Your goals, viewed over time.',
      false,
    ) +
    weeklyReviews() +
    timeOfDayInsights() +
    `<div class="insight-grid"><div class="stat-box"><small>Total entries</small><strong>${entries.length}</strong><small>Efforts worth counting</small></div><div class="stat-box"><small>Active days</small><strong>${activeDays.size}</strong><small>Days you showed up</small></div><div class="stat-box"><small>Completed challenges</small><strong>${challenges.filter((c) => stats(c).completed).length}</strong><small>Chapters finished</small></div></div><section class="card"><div class="section-heading"><h2>Recent activity</h2><span>Last 7 days · number of logs</span></div><div class="bar-chart">${week.map((d) => `<div class="bar-group"><small>${d.count}</small><div class="bar" style="height:${(d.count / max) * 110}px"></div><small>${weekdays[weekday(d.date)]}</small></div>`).join('')}</div></section><div class="toolbar"><h2>Challenge breakdown</h2></div><div class="cards">${challenges.map(card).join('') || empty()}</div>`;
}
function settings() {
  const native = !!window.StrideAndroid;
  open(
    `${title('Settings')}<div class="about-brand"><span class="product-mark">Z</span><div><strong>Zelo · by For The Wynne</strong><p>Turn effort into progress.</p></div></div><h3>Keep your progress safe</h3><div id="auto-backup-status"></div>${native ? '<button class="primary full" data-action="backup-setup">Set up automatic backup</button>' : '<p class="help">Automatic Drive/file backups are available in the Android app.</p>'}<details class="options-panel"><summary>Manual backup & restore</summary><button class="secondary full" data-action="export">Export a backup</button><button class="secondary full" data-action="import">Restore from a file</button><p class="help">Restoring replaces your current challenges. You’ll review the file before confirming.</p></details>${updateSection()}<h3>Make logging easier</h3>${native ? '<button class="secondary full" data-action="widget">Add home-screen widget</button><button class="secondary full" data-action="notifications">Notification settings</button>' : '<p class="help">Widgets and reminders are available on Android.</p>'}<p class="help">Set reminders inside a challenge’s Schedule & reminders. Delivery may be delayed by battery settings.</p><details class="options-panel"><summary>About Zelo</summary><p>Zelo is inspired by Zelos, the Greek spirit of zeal and emulation. Your benchmark is your own previous chapter.</p><p class="help">Independent software. Cleverly built. No health-data integrations.</p><p class="help"><a href="https://github.com/K33k0/zelo/blob/main/PRIVACY.md" data-external="https://github.com/K33k0/zelo/blob/main/PRIVACY.md" target="_blank" rel="noopener noreferrer">Privacy policy</a> · <a href="https://github.com/K33k0/zelo/security/policy" data-external="https://github.com/K33k0/zelo/security/policy" target="_blank" rel="noopener noreferrer">Report a security issue</a></p></details><div class="brand-footer"><span>Zelo 2.6.0</span><b>by For The Wynne</b></div>`,
  );
  updateBackupStatus();
  const auto = $('#update-auto');
  if (auto) auto.onchange = () => window.StrideAndroid?.setAutoUpdateCheck(auto.checked);
}
function updateInfo() {
  try {
    return window.StrideAndroid?.updateInfo ? JSON.parse(window.StrideAndroid.updateInfo()) : null;
  } catch {
    return null;
  }
}
function updateSection() {
  const info = updateInfo();
  if (!info) return '';
  if (!info.supported)
    return `<h3>Updates</h3><p class="help">${info.store ? 'Zelo ' + esc(info.current) + ' · updates arrive through Google Play.' : 'Automatic updates are off for this build.'}</p>`;
  return `<h3>Updates</h3><div id="update-status" role="status">${info.available ? updateReadyHtml(info.available) : `<p class="help">Zelo ${esc(info.current)}${info.busy ? ' · working…' : ''}</p>`}</div><button class="secondary full" data-action="update-check">Check for updates</button><label class="check-label"><input type="checkbox" id="update-auto" ${info.autoCheck ? 'checked' : ''}> Check for new versions automatically</label><p class="help">Updates come from Zelo’s GitHub releases and are verified before installing. Your progress stays on this device.</p>`;
}
function updateReadyHtml(r) {
  return `<div class="backup-status"><strong>Zelo ${esc(r.version)} is available</strong>${r.notes ? `<p class="release-notes">${esc(r.notes)}</p>` : ''}<button class="primary full" data-action="update-install">Update now</button><button class="text-button" data-external="${esc(r.page)}">Release notes ↗</button></div>`;
}
window.updateStatus = (s) => {
  const box = modal.open && $('#update-status');
  if (s.state === 'available') {
    if (box) box.innerHTML = updateReadyHtml(s.release);
    else if (!modal.open)
      open(
        `${title('Update available')}<p>Zelo ${esc(s.release.version)} is ready. You’re on ${esc(updateInfo()?.current || 'an older version')}.</p>${s.release.notes ? `<p class="release-notes">${esc(s.release.notes)}</p>` : ''}<button class="primary full" data-action="update-install">Update now</button><button class="secondary full" data-action="close">Later</button><button class="text-button" data-update-skip="${esc(s.release.version)}">Skip this version</button>`,
      );
    return;
  }
  if (box) {
    box.innerHTML = `<p class="help">${esc(s.message || (s.state === 'checking' ? 'Checking GitHub…' : ''))}</p>`;
    if (s.state === 'error' && s.release) box.innerHTML += updateReadyHtml(s.release);
  } else if (s.message) toast(s.message);
};
// ---- Sharing: a story-sized image plus a short caption, sent to any app the person picks.
let pendingShare = null;
function shareText(c, s) {
  const daily = c.mode === 'daily';
  if (s.completed)
    return daily
      ? `I completed “${c.name}”: ${s.hitDays} of ${s.required} sessions. 💪 #Zelo`
      : `I completed “${c.name}”: ${fmt(s.total)} ${c.unit}! 💪 #Zelo`;
  return daily
    ? `${s.hitDays} of ${s.required} sessions done on “${c.name}”. ${Math.floor(s.progress * 100)}% there. #Zelo`
    : `${fmt(s.total)} of ${fmt(s.target)} ${c.unit} on “${c.name}”. ${Math.floor(s.progress * 100)}% there. #Zelo`;
}
function wrapLines(ctx, text, width, max) {
  const words = text.split(/\s+/),
    lines = [];
  let line = '';
  for (const w of words) {
    const next = line ? line + ' ' + w : w;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > max) {
    lines.length = max;
    lines[max - 1] = lines[max - 1].replace(/\s*\S*$/, '') + '…';
  }
  return lines;
}
async function shareCard(c, s) {
  await document.fonts?.ready;
  const W = 1080,
    H = 1920,
    canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d'),
    daily = c.mode === 'daily',
    pct = Math.max(0, Math.min(1, s.progress));
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1b1650');
  bg.addColorStop(0.55, '#0f1123');
  bg.addColorStop(1, '#2a0f3d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, 160, 0, W * 0.85, 160, 700);
  glow.addColorStop(0, '#7c3aed55');
  glow.addColorStop(1, '#7c3aed00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#a78bfa';
  ctx.font = '700 40px Inter, sans-serif';
  ctx.fillText(
    s.completed ? 'CHALLENGE COMPLETE' : daily ? 'STRICT SESSIONS' : 'FLEXIBLE TOTAL',
    W / 2,
    260,
  );
  ctx.fillStyle = '#f4f5ff';
  ctx.font = '800 92px Inter, sans-serif';
  wrapLines(ctx, c.name, W - 160, 3).forEach((l, i) => ctx.fillText(l, W / 2, 390 + i * 104));
  const cx = W / 2,
    cy = 1010,
    r = 300;
  ctx.lineWidth = 46;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffff14';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  const ring = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  ring.addColorStop(0, '#7c3aed');
  ring.addColorStop(1, '#ff2d87');
  ctx.strokeStyle = ring;
  if (pct > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(pct, 0.005));
    ctx.stroke();
  }
  ctx.fillStyle = '#f4f5ff';
  ctx.font = '800 150px Inter, sans-serif';
  ctx.fillText(s.completed ? '✓' : `${Math.floor(pct * 100)}%`, cx, cy + 50);
  ctx.fillStyle = '#a7a9c6';
  ctx.font = '600 44px Inter, sans-serif';
  ctx.fillText(
    daily
      ? `${s.hitDays} / ${s.required} sessions`
      : `${fmt(s.total)} / ${fmt(s.target)} ${c.unit}`,
    cx,
    cy + 130,
  );
  const stats2 = [
    s.streak > 0
      ? [String(s.streak), 'day streak']
      : [String(new Set(c.logs.map((l) => l.date)).size), 'active days'],
    [daily ? String(s.hitDays) : fmt(s.total), daily ? 'sessions' : c.unit],
    [s.completed ? '🏁' : String(s.remainingDays), s.completed ? 'finished' : 'days left'],
  ];
  stats2.forEach(([v, label], i) => {
    const x = 210 + i * 330;
    ctx.fillStyle = '#ffffff0d';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - 140, 1440, 280, 200, 36) : ctx.rect(x - 140, 1440, 280, 200);
    ctx.fill();
    ctx.fillStyle = '#f4f5ff';
    ctx.font = '800 64px Inter, sans-serif';
    ctx.fillText(wrapLines(ctx, v, 250, 1)[0], x, 1540);
    ctx.fillStyle = '#a7a9c6';
    ctx.font = '600 32px Inter, sans-serif';
    ctx.fillText(wrapLines(ctx, label, 250, 1)[0], x, 1595);
  });
  ctx.fillStyle = '#f4f5ff';
  ctx.font = '800 56px Inter, sans-serif';
  ctx.fillText('zelo', W / 2, 1790);
  ctx.fillStyle = '#a7a9c6';
  ctx.font = '500 30px Inter, sans-serif';
  ctx.fillText('by For The Wynne', W / 2, 1838);
  return canvas;
}
async function shareChallenge(id) {
  const c = challenges.find((x) => x.id === id);
  if (!c) return;
  const s = stats(c),
    canvas = await shareCard(c, s);
  pendingShare = { name: c.name, text: shareText(c, s), data: canvas.toDataURL('image/png') };
  open(
    `${title(s.completed ? 'Share your win' : 'Share your progress')}<img class="share-preview" src="${pendingShare.data}" alt="Share card for ${esc(c.name)}"><p class="help">Shows the challenge name and progress only, never your notes. Pick Instagram, Snapchat or any app on the next screen.</p><button class="primary full" data-action="share-send">Share ↗</button>`,
  );
}
window.shareFailed = () => toast('Couldn’t open sharing. Try again.');
async function sendShare() {
  const p = pendingShare;
  if (!p) return;
  const base64 = p.data.split(',')[1];
  if (window.StrideAndroid?.shareImage) {
    window.StrideAndroid.shareImage(base64, p.text);
    return;
  }
  try {
    const blob = await (await fetch(p.data)).blob(),
      file = new File([blob], 'zelo-progress.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], text: p.text });
      return;
    }
  } catch (e) {
    if (e?.name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = p.data;
  a.download = 'zelo-progress.png';
  a.click();
  try {
    await navigator.clipboard?.writeText(p.text);
    toast('Image saved and caption copied. Post it anywhere.');
  } catch {
    toast('Image saved. Post it anywhere.');
  }
}
function updateBackupStatus() {
  const box = $('#auto-backup-status');
  if (!box || !window.StrideAndroid?.backupStatus) return;
  try {
    const b = JSON.parse(window.StrideAndroid.backupStatus());
    box.innerHTML = !b.enabled
      ? '<p class="help">Automatic backups are off. Choose Google Drive or another location in Android’s file picker.</p>'
      : `<div class="backup-status"><strong>${b.reconnect ? 'Choose your backup file again' : b.error ? 'Backup needs attention' : b.pending || b.hasChanges ? 'Changes waiting to back up' : 'Backup file is up to date'}</strong><p>${esc(b.name || 'Zelo backup')}</p><p class="help">${b.lastSaved ? 'Last saved: ' + new Date(b.lastSaved).toLocaleString() : 'First backup hasn’t finished yet.'}</p>${b.error ? `<p class="help">${esc(b.error)}</p>` : ''}<div class="mission-actions"><button class="secondary" data-action="backup-now">Back up now</button><button class="text-button" data-action="backup-setup">Change file</button><button class="text-button" data-action="backup-stop">Turn off</button></div></div>`;
  } catch (e) {
    box.textContent = 'Backup status is unavailable. Your progress is still on this device.';
  }
}
function backupSetup() {
  open(
    `${title('Automatic backup')}<p>Keep up to 10 recent versions in one backup file.</p><ol class="setup-steps"><li>Tap Choose backup file.</li><li>In Android’s file picker, choose <b>Google Drive</b> (or another location).</li><li>Save the file. Zelo updates it after your progress changes.</li></ol><p class="help">Drive handles cloud upload. If your phone is offline, it may finish syncing later. The last-saved status means the backup file was updated.</p><button class="primary full" data-action="backup-connect">Choose backup file</button><button class="secondary full" data-action="settings">Back to settings</button>`,
  );
}

function weeklyReviews() {
  const current = reviewPeriod === 'current',
    all = challenges.map((c) => ({ c, r: weeklyReview(c) }));
  const rows = all.filter(({ r }) =>
    current ? r.nextSessions || r.currentTotal : r.expected || r.total,
  );
  const range = all[0]?.r;
  return `<section class="weekly-review"><div class="section-heading"><h2>Your weekly review</h2><div class="tabs" role="group" aria-label="Review period"><button data-review="current" class="${current ? 'selected' : ''}">This week</button><button data-review="last" class="${!current ? 'selected' : ''}">Last week</button></div></div><p class="review-period">${range ? `${dateLabel(current ? range.nextStart : range.start)} – ${dateLabel(current ? range.nextEnd : range.end)} · Monday–Sunday` : 'Monday–Sunday'}${current ? ' · In progress' : ''}</p>${
    !rows.length
      ? `<p>${current ? 'No challenges are scheduled this week yet.' : 'No scheduled goals or activity last week.'}</p>`
      : rows
          .map(({ c, r }) => {
            const amount = current ? r.currentTotal : r.total,
              days = current ? r.currentActiveDays : r.activeDays;
            let summary,
              next = '';
            if (c.mode === 'daily') {
              const hits = current ? r.nextCompleted : r.completed,
                required = current ? r.nextSessions : r.expected,
                missed = current ? r.nextMissed : r.missed;
              summary = required
                ? `${hits} of ${required} target ${required === 1 ? 'day' : 'days'} met${missed ? ` · ${missed} missed` : ''}.`
                : 'No targets scheduled for this week.';
              if (current && required)
                next = r.nextAvailableSessions
                  ? `${r.nextAvailableSessions} more target ${r.nextAvailableSessions === 1 ? 'day can' : 'days can'} be completed this week. ${fmt(r.todayRemaining)} ${esc(c.unit)} left today.`
                  : r.nextRemainingSessions
                    ? 'No eligible days remain to make up those missed targets.'
                    : 'This week’s target is met.';
            } else if (current) {
              summary = stats(c).completed
                ? 'Overall goal complete.'
                : `${fmt(r.nextRemaining)} ${esc(c.unit)} remaining in this week’s plan.`;
              next = r.ended
                ? 'This challenge has ended.'
                : `${r.nextTrainingDays} scheduled ${r.nextTrainingDays === 1 ? 'day' : 'days'} left this week · ${fmt(r.todayRemaining)} ${esc(c.unit)} left today.`;
            } else {
              summary = r.completedAtEnd
                ? 'Overall goal was complete by the end of this week.'
                : Math.abs(r.paceDifference) < 0.005
                  ? 'On pace at the end of this week.'
                  : `${fmt(Math.abs(r.paceDifference))} ${esc(c.unit)} ${r.paceDifference > 0 ? 'ahead of' : 'behind'} the overall plan at week end.`;
              next = 'Earlier progress counts towards your overall pace.';
            }
            return `<article class="review-row"><button class="card-title" data-detail="${esc(c.id)}"><h3>${esc(c.name)}</h3></button><p>${fmt(amount)} ${esc(c.unit)} logged on ${days} ${days === 1 ? 'day' : 'days'}.</p><p><strong>${summary}</strong></p>${next ? `<p class="help">${next}</p>` : ''}</article>`;
          })
          .join('')
  }</section>`;
}
function exportBackup() {
  const json = JSON.stringify({ version: 2, challenges }, null, 2);
  if (new Blob([json]).size > 5e6) {
    toast('Backup exceeds the 5 MB import limit.');
    return;
  }
  if (window.StrideAndroid) {
    window.StrideAndroid.exportData(json);
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' })),
    a = document.createElement('a');
  a.href = url;
  a.download = 'zelo-backup.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Backup downloaded.');
}

function confirmRestore(incoming) {
  open(
    `${title('Restore your progress?')}<p>This file contains <strong>${incoming.length} challenges</strong> and <strong>${incoming.reduce((n, c) => n + c.logs.length, 0)} logs</strong>.</p><p>It will replace your current ${challenges.length} challenges. Export them first if you want to keep them.</p><button class="primary full" id="confirm-restore">Replace and restore</button><button class="secondary full" data-action="close">Cancel</button>`,
  );
  $('#confirm-restore').onclick = () => {
    if (persist(incoming, { restore: true })) {
      loadError = false;
      recoveryRaw = null;
      selected = null;
      close();
      render();
      toast('Your progress is restored.');
    }
  };
}
window.restoreBackup = (text) => {
  try {
    const file = JSON.parse(text);
    if (file.format !== 'zelo-backup-history') {
      confirmRestore(parseBackup(text));
      return;
    }
    if (
      file.version !== 1 ||
      !Array.isArray(file.snapshots) ||
      !file.snapshots.length ||
      file.snapshots.length > 10
    )
      throw Error('This backup history is not supported.');
    const versions = file.snapshots.flatMap((v, i) => {
      try {
        const challenges = parseBackup(JSON.stringify(v.data));
        if (!Number.isFinite(Date.parse(v.savedAt))) return [];
        return [{ ...v, challenges, index: i }];
      } catch {
        return [];
      }
    });
    if (!versions.length) throw Error('No readable backup versions found.');
    open(
      `${title('Choose a backup version')}<p>Pick the progress you want to restore. Your current challenges will be replaced.</p><label for="backup-version">Saved version</label><select id="backup-version">${versions.map((v, i) => `<option value="${i}" ${i === versions.length - 1 ? 'selected' : ''}>${i === versions.length - 1 ? 'Most recent · ' : ''}${esc(new Date(v.savedAt).toLocaleString())} · ${v.challenges.length} challenges</option>`).join('')}</select><p id="version-summary" class="help"></p><button class="primary full" id="review-version">Review this version</button><button class="secondary full" data-action="close">Cancel</button>`,
    );
    const summary = () => {
      const v = versions[Number($('#backup-version').value)];
      $('#version-summary').textContent =
        `${v.challenges.reduce((n, c) => n + c.logs.length, 0)} logs in this version. Nothing changes until you confirm on the next screen.`;
    };
    $('#backup-version').onchange = summary;
    $('#review-version').onclick = () =>
      confirmRestore(versions[Number($('#backup-version').value)].challenges);
    summary();
  } catch (e) {
    toast('Could not restore: ' + e.message);
  }
};
window.backupConnected = () => {
  settings();
  toast('Backup file selected. Your first backup is queued.');
};
window.backupConnectionFailed = () => {
  settings();
  toast('That location did not allow ongoing access. Choose a different backup file.');
};
window.backupSaved = () => toast('Backup saved.');
window.backupFailed = () => toast('Could not read or save the backup. Try another file.');
window.handleBack = () => {
  if (modal.open) {
    close();
    return true;
  }
  if (selected) {
    selected = null;
    view = 'challenges';
    render();
    return true;
  }
  if (view !== 'today') {
    go('today');
    return true;
  }
  return false;
};
$('#import-file').onchange = async (e) => {
  const f = e.target.files[0];
  if (f) {
    if (f.size > 5e6) toast('Choose a backup smaller than 5 MB.');
    else window.restoreBackup(await f.text());
  }
  e.target.value = '';
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button,a.brand,a[data-external]');
  if (!b) return;
  if (b.dataset.external) {
    if (window.StrideAndroid?.openExternalLink) {
      e.preventDefault();
      window.StrideAndroid.openExternalLink(b.dataset.external);
    }
    return;
  }
  const d = b.dataset;
  if (d.review) {
    reviewPeriod = d.review;
    render();
    return;
  }
  if (b.matches('.brand')) {
    e.preventDefault();
    go('today');
  }
  if (d.nav) go(d.nav);
  if (d.filter) {
    filter = d.filter;
    render();
  }
  if (d.detail) {
    selected = d.detail;
    view = 'challenges';
    render();
    window.scrollTo(0, 0);
  }
  if (d.log) logForm(d.log);
  if (d.quick) quickLog(d.quick);
  if (d.edit) challengeForm(d.edit);
  if (d.plan) planForm(d.plan);
  if (d.repeat) repeatForm(d.repeat);
  if (d.share) shareChallenge(d.share);
  if (d.action === 'share-send') sendShare();
  if (d.template) challengeForm(null, d.template);
  if (d.editLog) logForm(d.cid, d.editLog);
  if (d.add)
    $('#amount').value =
      Math.round(((Number($('#amount').value) || 0) + Number(d.add)) * 100) / 100;
  if (d.deleteLog) {
    const c = challenges.find((c) => c.id === d.cid),
      l = c.logs.find((l) => l.id === d.deleteLog);
    open(
      `${title('Delete this entry?')}<p>${fmt(l.amount)} ${esc(c.unit)} on ${dateLabel(l.date)} will be removed.</p><button class="primary full" id="confirm-delete">Delete entry</button><button class="secondary full" data-action="close">Keep entry</button>`,
    );
    $('#confirm-delete').onclick = () => {
      if (
        persist(
          challenges.map((x) =>
            x.id === c.id ? { ...x, logs: x.logs.filter((y) => y.id !== l.id) } : x,
          ),
        )
      ) {
        close();
        render();
        toast('Entry deleted.');
      }
    };
  }
  if (d.deleteChallenge) {
    const c = challenges.find((c) => c.id === d.deleteChallenge);
    open(
      `${title('Delete this challenge?')}<p>${esc(c.name)} and all ${c.logs.length} entries will be removed.</p><button class="primary full" id="confirm-delete">Delete challenge</button><button class="secondary full" data-action="close">Keep challenge</button>`,
    );
    $('#confirm-delete').onclick = () => {
      if (persist(challenges.filter((x) => x.id !== c.id))) {
        selected = null;
        close();
        render();
        toast('Challenge deleted.');
      }
    };
  }
  if (d.action === 'settings') settings();
  if (d.action === 'backup-setup') backupSetup();
  if (d.action === 'backup-connect') window.StrideAndroid?.connectBackup();
  if (d.action === 'backup-now') {
    window.StrideAndroid?.backupNow();
    updateBackupStatus();
    toast('Backup requested. You can keep using Zelo.');
  }
  if (d.action === 'backup-stop') {
    open(
      `${title('Turn off automatic backups?')}<p>Your existing backup file stays where it is. New changes will only be saved on this device until you set up backups again.</p><button class="primary full" id="stop-backup-confirm">Turn off automatic backups</button><button class="secondary full" data-action="settings">Keep backups on</button>`,
    );
    $('#stop-backup-confirm').onclick = () => {
      window.StrideAndroid?.stopBackups();
      settings();
    };
  }
  if (d.action === 'new') challengeForm();
  if (d.action === 'close') close();
  if (d.action === 'back') go('challenges');
  if (d.action === 'export') exportBackup();
  if (d.action === 'import') {
    if (window.StrideAndroid) window.StrideAndroid.importData();
    else $('#import-file').click();
  }
  if (d.action === 'update-check') window.StrideAndroid?.checkForUpdates();
  if (d.action === 'update-install') {
    if (!$('#update-status')) settings();
    window.StrideAndroid?.installUpdate();
  }
  if (d.updateSkip) {
    window.StrideAndroid?.skipUpdate(d.updateSkip);
    close();
  }
  if (d.action === 'widget') window.StrideAndroid?.pinWidget();
  if (d.action === 'notifications') window.StrideAndroid?.notificationSettings();
});
setInterval(() => {
  if (modal.open && $('#auto-backup-status')) updateBackupStatus();
}, 2000);
$('#settings').onclick = settings;
modal.addEventListener('click', (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      close();
  }
});
setInterval(() => refreshCurrentDay(), 30000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshCurrentDay({ force: true, readNative: true });
});
window.addEventListener('focus', () => refreshCurrentDay({ force: true, readNative: true }));
window.addEventListener('pageshow', () => refreshCurrentDay({ force: true, readNative: true }));
// Recheck before handling an action: a sleeping WebView may not have run its timers yet.
document.addEventListener('click', () => refreshCurrentDay(), true);
document.addEventListener('submit', () => refreshCurrentDay(), true);
scheduleDayRefresh();
render();
if (loadError)
  open(
    `${title('Saved data needs attention')}<p>Your saved progress couldn’t be read. It has not been overwritten. Restore a backup before adding new challenges.</p><button class="primary full" data-action="import">Restore backup</button>`,
  );
