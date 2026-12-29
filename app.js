'use strict';

// Mỗi khoản: { id, createdAt, type, source, title, amount, month, labelId }
// type: 'income' (đầu vào) hoặc 'expense' (đầu ra). source: 'wife', 'husband' hoặc 'other'.
const SALARIES = { wife: 'Lương vợ', husband: 'Lương chồng' };

// Mỗi nhãn: { id, name, color }. Khoản trỏ tới nhãn đã xoá được coi là chưa gắn nhãn.
const LABEL_COLORS = [
  ['#257de0', 'Xanh dương'], ['#f47230', 'Cam'], ['#00b894', 'Xanh ngọc'], ['#f2a600', 'Vàng'],
  ['#ee7fac', 'Hồng'], ['#008a17', 'Xanh lá'], ['#6a4ce2', 'Tím'], ['#ec4647', 'Đỏ'],
];

const $ = selector => document.querySelector(selector);
const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const pad = n => String(n).padStart(2, '0');
const money = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('vi-VN') + ' ₫';
const digits = s => s.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
const grouped = s => (digits(s) ? Number(digits(s)).toLocaleString('vi-VN') : '');
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function compact(n) {
  const f = x => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  if (n >= 1e9) return f(n / 1e9) + ' tỷ';
  if (n >= 1e6) return f(n / 1e6) + ' tr';
  if (n >= 1e3) return f(n / 1e3) + 'K';
  return String(n);
}

// Tháng được lưu dạng 'YYYY-MM' theo giờ địa phương.
const toMonthKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const thisMonth = () => toMonthKey(new Date());
function shiftMonth(month, by) {
  const [y, m] = month.split('-').map(Number);
  return toMonthKey(new Date(y, m - 1 + by, 1));
}
const monthName = month => `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`;

/* ---------- Lưu trữ ---------- */
const STORE_KEY = 'so-chi-tieu';
/** Chuyển khoản ghi bằng bản đầu (có ngày và danh mục) sang dạng theo tháng. */
function upgrade(t) {
  if (t.month) return t;
  const names = { food: 'Ăn uống', transport: 'Đi lại', bills: 'Hoá đơn', shopping: 'Mua sắm', home: 'Nhà cửa',
    health: 'Sức khoẻ', fun: 'Giải trí', education: 'Học tập', salary: 'Lương', bonus: 'Thưởng', sales: 'Bán hàng', gift: 'Được tặng' };
  return { ...t, month: t.date.slice(0, 7), source: 'other', title: t.note || names[t.category] || 'Khoản khác' };
}
function load() {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw) {
    try {
      const data = JSON.parse(raw);
      if (Array.isArray(data.transactions)) return { transactions: data.transactions.map(upgrade), budget: data.budget || 0, labels: data.labels || [] };
    } catch { /* xử lý bên dưới */ }
    // Dữ liệu hỏng: giữ lại một bản thay vì ghi đè mất.
    localStorage.setItem(`${STORE_KEY}-hong-${Date.now()}`, raw);
  }
  return { transactions: [], budget: 0, labels: [] };
}
let state = load();
let month = thisMonth();
let view = 'month';
let editing = null; // khoản đang mở trong form

/** Lưu trạng thái mới; nếu máy không lưu được thì giữ nguyên trạng thái cũ. */
function commit(next) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    toast('Không lưu được. Bộ nhớ trình duyệt đã đầy hoặc bị chặn.');
    return false;
  }
  state = next;
  render();
  return true;
}

/* ---------- Hiển thị ---------- */
const sum = (list, type) => list.reduce((s, t) => (t.type === type ? s + t.amount : s), 0);
const labelOf = t => state.labels.find(l => l.id === t.labelId);
const dot = label => `<i class="dot" style="background:${escapeHtml(label.color)}"></i>`;
const inMonth = m => state.transactions.filter(t => t.month === m);
const inYear = y => state.transactions.filter(t => t.month.startsWith(`${y}-`));

function render() {
  const year = month.slice(0, 4);
  const isMonth = view === 'month';
  const list = isMonth ? inMonth(month) : inYear(year);
  const income = sum(list, 'income');
  const expense = sum(list, 'expense');
  $('#period').textContent = isMonth ? monthName(month) : `Năm ${year}`;
  $('#prev').setAttribute('aria-label', isMonth ? 'Tháng trước' : 'Năm trước');
  $('#next').setAttribute('aria-label', isMonth ? 'Tháng sau' : 'Năm sau');
  $('#net-label').textContent = isMonth ? 'Còn lại trong tháng' : 'Còn lại cả năm';
  $('#net').textContent = money(income - expense);
  $('#sum-income').textContent = money(income);
  $('#sum-expense').textContent = money(-expense);
  $('#view-month').hidden = !isMonth;
  $('#view-year').hidden = isMonth;
  if (isMonth) {
    renderEntries(list);
    renderBudget(expense);
  } else {
    renderMonths(year);
    renderTitles('income', list);
    renderTitles('expense', list);
  }
  renderLabels(list);
  renderBackupStatus();
}

function renderEntries(list) {
  const tag = label => (label ? `<span class="tag">${dot(label)}${escapeHtml(label.name)}</span>` : '');
  const row = t => `<button class="tx" data-id="${escapeHtml(t.id)}">
    <span class="what">${escapeHtml(t.title)}${tag(labelOf(t))}</span>
    <span class="sum ${t.type === 'income' ? 'plus' : ''}">${t.type === 'income' ? '+' : '−'}${money(t.amount)}</span></button>`;
  const ordered = [...list].sort((a, b) => a.createdAt - b.createdAt);

  const salaries = Object.entries(SALARIES).map(([source, title]) => {
    const t = list.find(x => x.source === source);
    return t ? row(t) : `<button class="tx" data-new="${source}"><span class="what">${title}</span><span class="sum unset">Nhập số tiền</span></button>`;
  });
  $('#incomes').innerHTML = salaries.join('')
    + ordered.filter(t => t.type === 'income' && !SALARIES[t.source]).map(row).join('')
    + '<button class="tx add" data-new="other">+ Thêm khoản khác</button>';
  $('#expenses').innerHTML = ordered.filter(t => t.type === 'expense').map(row).join('')
    + '<button class="tx add" data-new="expense">+ Thêm đầu ra</button>';
}

function renderBudget(expense) {
  const card = $('#budget-card');
  const level = budgetLevel(expense);
  card.className = `card budget ${level}`;
  if (!state.budget) {
    card.innerHTML = '<strong>Đặt hạn mức chi mỗi tháng</strong><br><span class="muted">App sẽ báo khi bạn sắp chi vượt.</span>';
    return;
  }
  const left = state.budget - expense;
  const message = level === 'over' ? `⛔ Đã vượt hạn mức ${money(-left)}`
    : level === 'warn' ? `⚠️ Sắp hết hạn mức, còn ${money(left)}`
    : `Còn được chi ${money(left)}`;
  const percent = Math.floor(expense / state.budget * 100);
  card.innerHTML = `
    <span class="row"><strong>${message}</strong><span>${percent}%</span></span>
    <span class="meter"><i style="width:${Math.min(percent, 100)}%"></i></span>
    <span class="muted">Hạn mức ${money(state.budget)} mỗi tháng. Chạm để sửa.</span>`;
}

function budgetLevel(expense) {
  if (!state.budget) return '';
  if (expense > state.budget) return 'over';
  return expense >= state.budget * 0.8 ? 'warn' : '';
}

/** Cộng dồn các khoản cùng tên (không phân biệt hoa thường) trong năm. */
function renderTitles(type, list) {
  const box = $(`#${type}-by-title`);
  const groups = new Map();
  list.filter(t => t.type === type).forEach(t => {
    const key = t.title.toLocaleLowerCase('vi');
    const group = groups.get(key) || { title: t.title, amount: 0 };
    group.amount += t.amount;
    groups.set(key, group);
  });
  if (!groups.size) {
    box.innerHTML = '<p class="empty">Chưa có khoản nào trong năm này.</p>';
    return;
  }
  const rows = [...groups.values()].sort((a, b) => b.amount - a.amount);
  box.innerHTML = rows.map(r => `
    <div class="cat">
      <div class="row"><span>${escapeHtml(r.title)}</span><strong>${money(r.amount)}</strong></div>
      <span class="bar ${type}" style="width:${r.amount / rows[0].amount * 100}%"></span>
    </div>`).join('');
}

/** Tổng đầu ra theo nhãn trong tháng hoặc năm đang xem. */
function renderLabels(list) {
  const expenses = list.filter(t => t.type === 'expense');
  $('#label-card').hidden = !expenses.some(labelOf);
  const rows = [...state.labels, null]
    .map(label => ({ label, amount: sum(expenses.filter(t => labelOf(t) == label), 'expense') }))
    .filter(r => r.amount)
    .sort((a, b) => !a.label - !b.label || b.amount - a.amount);
  const max = Math.max(...rows.map(r => r.amount));
  $('#by-label').innerHTML = rows.map(({ label, amount }) => `
    <div class="cat">
      <div class="row"><span>${label ? dot(label) + escapeHtml(label.name) : 'Chưa gắn nhãn'}</span><strong>${money(amount)}</strong></div>
      <span class="bar tinted" style="width:${amount / max * 100}%;background:${label ? escapeHtml(label.color) : 'var(--axis)'}"></span>
    </div>`).join('');
}

/** Bước chia trục đẹp (1, 2, 5 × 10ⁿ) sao cho có tối đa 4 khoảng. */
function axisStep(max) {
  const base = 10 ** Math.floor(Math.log10(max / 4));
  return [1, 2, 5, 10].map(k => k * base).find(s => s * 4 >= max);
}

function renderMonths(year) {
  const data = Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${pad(i + 1)}`;
    const list = inMonth(m);
    return { m, income: sum(list, 'income'), expense: sum(list, 'expense') };
  });
  const max = Math.max(...data.flatMap(d => [d.income, d.expense]), 1000);
  const step = axisStep(max);
  const count = Math.ceil(max / step);
  const top = step * count;
  const ticks = Array.from({ length: count + 1 }, (_, i) => i * step);
  const bar = (type, value) => (value ? `<i class="${type}" style="height:${value / top * 100}%"></i>` : '');
  const describe = d => `${monthName(d.m)}: vào ${money(d.income)}, ra ${money(d.expense)}`;

  $('#by-month').innerHTML = `<div class="plot">
    ${ticks.map(t => `<div class="tick ${t ? '' : 'zero'}" style="bottom:${t / top * 100}%"><span>${compact(t)}</span></div>`).join('')}
    <div class="cols">${data.map(d => `
      <button class="col" data-month="${d.m}" aria-pressed="${d.m === month}" aria-label="${describe(d)}" title="${describe(d)}">
        <span class="bars">${bar('income', d.income)}${bar('expense', d.expense)}</span>
        <span class="name">${Number(d.m.slice(5))}</span>
      </button>`).join('')}</div></div>`;
  $('#readout').textContent = describe(data.find(d => d.m === month));
  const line = (name, d) => `<tr><th>${name}</th><td>${money(d.income)}</td><td>${money(d.expense)}</td></tr>`;
  const total = { income: data.reduce((s, d) => s + d.income, 0), expense: data.reduce((s, d) => s + d.expense, 0) };
  $('#month-table').innerHTML = `<table><thead><tr><th>Tháng</th><th>Đầu vào</th><th>Đầu ra</th></tr></thead>
    <tbody>${data.map(d => line(Number(d.m.slice(5)), d)).join('')}</tbody>
    <tfoot>${line('Cả năm', total)}</tfoot></table>`;
}

let toastTimer;
function toast(text, undo) {
  const box = $('#toast');
  const button = box.querySelector('button');
  box.querySelector('span').textContent = text;
  button.hidden = !undo;
  button.onclick = () => { box.hidden = true; undo(); };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, undo ? 7000 : 3500);
}

/* ---------- Form thêm / sửa ---------- */
const txForm = $('#tx-form');

function showError(text, field) {
  $('#tx-error').textContent = text;
  for (const input of [txForm.elements.title, txForm.elements.amount]) {
    input.setAttribute('aria-invalid', String(input === field));
  }
  if (field) field.focus();
}

/** Mở form. `tx` có id là sửa, chưa có id là thêm mới. */
function openForm(tx) {
  editing = tx;
  const { title, amount } = txForm.elements;
  const isSalary = Boolean(SALARIES[tx.source]);
  $('#tx-title').textContent = isSalary ? tx.title
    : `${tx.id ? 'Sửa' : 'Thêm'} ${tx.type === 'income' ? 'khoản khác' : 'đầu ra'}`;
  $('#tx-month').textContent = monthName(tx.month);
  $('#title-field').hidden = isSalary;
  $('#delete').hidden = !tx.id;
  title.value = tx.title;
  title.placeholder = tx.type === 'income' ? 'Ví dụ: Thưởng' : 'Ví dụ: Tiền ăn';
  amount.value = tx.amount ? grouped(String(tx.amount)) : '';
  // Gợi ý lại các tên đã dùng, để cùng một khoản được cộng dồn theo năm.
  const used = new Set(state.transactions.filter(t => t.type === tx.type && !SALARIES[t.source]).map(t => t.title));
  $('#titles').innerHTML = [...used].map(t => `<option value="${escapeHtml(t)}">`).join('');
  $('#label-field').hidden = tx.type !== 'expense';
  renderLabelChips(tx.labelId);
  showError('');
  $('#tx-dialog').showModal();
  if (!tx.id) (isSalary ? amount : title).focus();
}

function openNew(kind) {
  const isExpense = kind === 'expense';
  openForm({ type: isExpense ? 'expense' : 'income', source: isExpense ? 'other' : kind, title: SALARIES[kind] || '', month });
}

txForm.addEventListener('submit', e => {
  e.preventDefault();
  const fields = txForm.elements;
  const title = fields.title.value.trim();
  const amount = Number(digits(fields.amount.value));
  if (!title) return showError('Hãy nhập tên khoản.', fields.title);
  if (!amount) return showError('Hãy nhập số tiền lớn hơn 0.', fields.amount);

  const tx = { ...editing, title, amount };
  if (tx.type === 'expense') tx.labelId = fields.label.value;
  let transactions;
  if (tx.id) {
    transactions = state.transactions.map(t => (t.id === tx.id ? tx : t));
  } else {
    tx.id = newId();
    tx.createdAt = Date.now();
    transactions = [...state.transactions, tx];
  }
  if (!commit({ ...state, transactions })) return;
  $('#tx-dialog').close();
  const level = tx.type === 'expense' ? budgetLevel(sum(inMonth(tx.month), 'expense')) : '';
  toast(level === 'over' ? 'Đã lưu. Tháng này đã vượt hạn mức chi.'
    : level === 'warn' ? 'Đã lưu. Tháng này sắp hết hạn mức chi.' : 'Đã lưu.');
  // Xin trình duyệt đừng tự dọn dữ liệu khi máy đầy.
  navigator.storage?.persist?.();
});

$('#delete').addEventListener('click', () => {
  const tx = editing;
  if (!commit({ ...state, transactions: state.transactions.filter(t => t.id !== tx.id) })) return;
  $('#tx-dialog').close();
  toast('Đã xoá.', () => commit({ ...state, transactions: [...state.transactions, tx] }));
});

/* ---------- Nhãn ---------- */
const labelForm = $('#label-form');
let editingLabel = null; // nhãn đang sửa, null là tạo mới

function renderLabelChips(selected) {
  const current = state.labels.some(l => l.id === selected) ? selected : '';
  const chip = (id, content) => `<label><input type="radio" name="label" value="${escapeHtml(id)}" ${id === current ? 'checked' : ''}><span>${content}</span></label>`;
  $('#label-chips').innerHTML = chip('', 'Không có')
    + state.labels.map(l => chip(l.id, dot(l) + escapeHtml(l.name))).join('')
    + '<button type="button" id="new-label">+ Nhãn mới</button>';
  $('#edit-label').hidden = !current;
}

function openLabelForm(label) {
  editingLabel = label;
  // Nhãn mới được gợi ý màu đầu tiên chưa dùng.
  const unused = LABEL_COLORS.find(([hex]) => !state.labels.some(l => l.color === hex)) || LABEL_COLORS[0];
  const color = label ? label.color : unused[0];
  $('#label-title').textContent = label ? 'Sửa nhãn' : 'Nhãn mới';
  $('#delete-label').hidden = !label;
  $('#label-error').textContent = '';
  $('#swatches').innerHTML = LABEL_COLORS.map(([hex, name]) =>
    `<label><input type="radio" name="color" value="${hex}" aria-label="${name}" ${hex === color ? 'checked' : ''}><span style="background:${hex}"></span></label>`).join('');
  labelForm.elements.name.value = label ? label.name : '';
  labelForm.elements.custom.value = color;
  $('#label-dialog').showModal();
  if (!label) labelForm.elements.name.focus();
}

$('#label-chips').addEventListener('click', e => {
  if (e.target.id === 'new-label') openLabelForm(null);
});
$('#label-chips').addEventListener('change', e => { $('#edit-label').hidden = !e.target.value; });
$('#edit-label').addEventListener('click', () => {
  openLabelForm(state.labels.find(l => l.id === txForm.elements.label.value));
});

// Ô "Chọn màu khác" luôn giữ màu đang chọn; bấm một màu có sẵn thì ô này đổi theo.
$('#swatches').addEventListener('change', e => { labelForm.elements.custom.value = e.target.value; });
labelForm.elements.custom.addEventListener('input', e => {
  $('#swatches').querySelectorAll('input').forEach(input => { input.checked = input.value === e.target.value; });
});

labelForm.addEventListener('submit', e => {
  e.preventDefault();
  const name = labelForm.elements.name.value.trim();
  const same = l => l !== editingLabel && l.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi');
  const error = !name ? 'Hãy nhập tên nhãn.' : state.labels.some(same) ? 'Đã có nhãn tên này.' : '';
  $('#label-error').textContent = error;
  if (error) return labelForm.elements.name.focus();

  const label = { id: editingLabel ? editingLabel.id : newId(), name, color: labelForm.elements.custom.value };
  const labels = editingLabel ? state.labels.map(l => (l.id === label.id ? label : l)) : [...state.labels, label];
  if (!commit({ ...state, labels })) return;
  $('#label-dialog').close();
  renderLabelChips(label.id);
});

$('#delete-label').addEventListener('click', () => {
  const label = editingLabel;
  const count = state.transactions.filter(t => t.labelId === label.id).length;
  // Hộp thoại che mất nút hoàn tác, nên hỏi lại trước khi xoá.
  if (count && !confirm(`Xoá nhãn "${label.name}"? ${count} khoản sẽ thành chưa gắn nhãn, số tiền giữ nguyên.`)) return;
  if (!commit({ ...state, labels: state.labels.filter(l => l.id !== label.id) })) return;
  $('#label-dialog').close();
  renderLabelChips('');
});

/* ---------- Hạn mức ---------- */
const budgetForm = $('#budget-form');
$('#budget-card').addEventListener('click', () => {
  budgetForm.amount.value = state.budget ? grouped(String(state.budget)) : '';
  $('#budget-dialog').showModal();
});
budgetForm.addEventListener('submit', e => {
  e.preventDefault();
  if (commit({ ...state, budget: Number(digits(budgetForm.amount.value)) })) $('#budget-dialog').close();
});

/* ---------- Sao lưu và khôi phục ---------- */
const BACKUP_KEY = `${STORE_KEY}-sao-luu`; // thời điểm sao lưu gần nhất
const REMIND_AFTER_DAYS = 30;

function renderBackupStatus() {
  const last = Number(localStorage.getItem(BACKUP_KEY));
  const days = Math.floor((Date.now() - last) / 864e5);
  const date = new Date(last).toLocaleDateString('vi-VN');
  $('#backup-status').textContent = !state.transactions.length && !last ? 'Tải ra một file để cất ở nơi khác, phòng khi mất máy.'
    : !last ? '⚠️ Bạn chưa sao lưu lần nào. Mất máy là mất dữ liệu.'
    : days >= REMIND_AFTER_DAYS ? `⚠️ Đã ${days} ngày chưa sao lưu (lần gần nhất: ${date}).`
    : `Sao lưu gần nhất: ${date}.`;
}

$('#backup').addEventListener('click', async () => {
  const now = new Date();
  const name = `so-chi-tieu-${toMonthKey(now)}-${pad(now.getDate())}.json`;
  const content = JSON.stringify({ app: STORE_KEY, savedAt: now.toISOString(), ...state }, null, 2);
  const file = new File([content], name, { type: 'application/json' });

  let shared = false;
  // Điện thoại có bảng chia sẻ thì gửi thẳng sang Zalo, Drive, Tệp...
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      shared = true;
    } catch (error) {
      if (error.name === 'AbortError') return; // người dùng đóng bảng chia sẻ
    }
  }
  if (!shared) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
  try { localStorage.setItem(BACKUP_KEY, String(Date.now())); } catch { /* chỉ mất lời nhắc, file vẫn có */ }
  renderBackupStatus();
  toast(shared ? 'Đã gửi file sao lưu.' : 'Đã tạo file sao lưu. Hãy cất file ở nơi khác ngoài máy này.');
});

/** Đọc nội dung file sao lưu; trả về null nếu file không hợp lệ. */
function parseBackup(text) {
  try {
    const data = JSON.parse(text);
    if (data.app !== STORE_KEY) return null;
    const transactions = data.transactions.map(upgrade);
    const labels = data.labels || [];
    const budget = data.budget || 0;
    const isAmount = n => Number.isSafeInteger(n) && n > 0;
    const valid = transactions.every(t => typeof t.id === 'string' && typeof t.title === 'string'
        && ['income', 'expense'].includes(t.type) && isAmount(t.amount) && /^\d{4}-(0[1-9]|1[0-2])$/.test(t.month))
      && labels.every(l => typeof l.id === 'string' && typeof l.name === 'string' && /^#[0-9a-f]{6}$/i.test(l.color))
      && (budget === 0 || isAmount(budget));
    return valid ? { transactions, labels, budget } : null;
  } catch {
    return null;
  }
}

$('#restore').addEventListener('click', () => $('#restore-file').click());
$('#restore-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  const next = parseBackup(await file.text().catch(() => ''));
  e.target.value = ''; // để chọn lại đúng file này vẫn được
  if (!next) return toast('File này không phải file sao lưu của app, hoặc đã bị hỏng.');
  const previous = state;
  if (previous.transactions.length && !confirm(
    `Thay ${previous.transactions.length} khoản đang có bằng ${next.transactions.length} khoản trong file sao lưu?`)) return;
  if (commit(next)) toast(`Đã khôi phục ${next.transactions.length} khoản.`, () => commit(previous));
});

/* ---------- Ô nhập tiền: tự thêm dấu chấm, giữ vị trí con trỏ ---------- */
document.querySelectorAll('.money').forEach(input => {
  input.addEventListener('input', () => {
    const digitsAfterCaret = input.value.slice(input.selectionStart).replace(/\D/g, '').length;
    input.value = grouped(input.value);
    let caret = input.value.length;
    for (let left = digitsAfterCaret; left > 0 && caret > 0; caret--) {
      if (/\d/.test(input.value[caret - 1])) left--;
    }
    // Đứng trước dấu chấm, để phím xoá luôn xoá được một chữ số.
    if (input.value[caret - 1] === '.') caret--;
    input.setSelectionRange(caret, caret);
    showError('');
  });
});
document.querySelectorAll('[data-thousand]').forEach(button => button.addEventListener('click', () => {
  const input = button.parentElement.querySelector('.money');
  const value = digits(input.value);
  if (value && value.length <= 9) input.value = grouped(value + '000');
  input.focus();
}));

/* ---------- Điều hướng ---------- */
function goTo(m) { month = m; render(); }
const step = by => goTo(shiftMonth(month, view === 'month' ? by : by * 12));
$('#prev').addEventListener('click', () => step(-1));
$('#next').addEventListener('click', () => step(1));
function showView(name) {
  view = name;
  document.querySelectorAll('[data-tab]').forEach(t => {
    if (t.dataset.tab === name) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  });
  render();
  scrollTo(0, 0);
}
document.querySelectorAll('[data-tab]').forEach(tab => tab.addEventListener('click', () => showView(tab.dataset.tab)));
$('#add').addEventListener('click', () => {
  if (view !== 'month') showView('month');
  openNew('expense');
});
$('#view-month').addEventListener('click', e => {
  const row = e.target.closest('.tx');
  if (!row) return;
  if (row.dataset.new) openNew(row.dataset.new);
  else openForm(state.transactions.find(t => t.id === row.dataset.id));
});
$('#by-month').addEventListener('click', e => {
  const col = e.target.closest('[data-month]');
  if (!col) return;
  goTo(col.dataset.month);
  $(`[data-month="${month}"]`).focus({ preventScroll: true });
});
document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', e => {
  if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
}));

// App mở ở hai tab: tab này nhận dữ liệu vừa lưu ở tab kia.
addEventListener('storage', e => {
  if (e.key === STORE_KEY) { state = load(); render(); }
});
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
