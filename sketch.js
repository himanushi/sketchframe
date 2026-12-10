const canvas = document.querySelector('#paper');
const context = canvas.getContext('2d');
const cursor = document.querySelector('#cursor');
const status = document.querySelector('#status');
const widthInput = document.querySelector('#width');
const heightInput = document.querySelector('#height');

const tools = {
  KeyF: { width: 5, color: '#000' },
  KeyD: { width: 36, color: '#fff' },
};

const history = [];
const undone = [];
const held = new Set();

let pointer = null;
let stroke = null;
let view = { scale: 1, offsetX: 0, offsetY: 0 };
let isPanning = false;
let panStart = { x: 0, y: 0 };
let panViewStart = { offsetX: 0, offsetY: 0 };
let activePointerId = null;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function screenToCanvas(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const sx = (clientX - rect.left) * canvas.width / rect.width;
  const sy = (clientY - rect.top) * canvas.height / rect.height;
  return {
    x: (sx - view.offsetX) / view.scale,
    y: (sy - view.offsetY) / view.scale,
  };
}

function segment(from, to, tool, ctx = context) {
  ctx.strokeStyle = tool.color;
  ctx.fillStyle = tool.color;
  ctx.lineWidth = tool.width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (from === to) {
    ctx.arc(to.x, to.y, tool.width / 2, 0, 2 * Math.PI);
    ctx.fill();
    return;
  }
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
}

function redraw() {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  for (const item of history) {
    segment(item.points[0], item.points[0], item.tool);
    for (let i = 1; i < item.points.length; i++) {
      segment(item.points[i - 1], item.points[i], item.tool);
    }
  }
  if (stroke) {
    segment(stroke.points[0], stroke.points[0], stroke.tool);
    for (let i = 1; i < stroke.points.length; i++) {
      segment(stroke.points[i - 1], stroke.points[i], stroke.tool);
    }
  }
  context.restore();
}

function finishStroke() {
  if (!stroke) return;
  history.push(stroke);
  undone.length = 0;
  stroke = null;
  scheduleDraft();
}

function activeTool() {
  return tools[[...held].at(-1)];
}

function updateCursor() {
  const tool = activeTool();
  cursor.toggleAttribute('data-eraser', Boolean(pointer && tool === tools.KeyD));
  if (!pointer) return;
  const rect = canvas.getBoundingClientRect();
  const sx = pointer.x * view.scale + view.offsetX;
  const sy = pointer.y * view.scale + view.offsetY;
  const displayScale = rect.width / canvas.width;
  const w = (tool ? tool.width * view.scale : 10) * displayScale;
  cursor.style.cssText = `left:${sx * displayScale}px;top:${sy * displayScale}px;width:${w}px;height:${w}px`;
}

function mark(point) {
  const tool = activeTool();
  if (!tool || isPanning) return;
  if (!stroke) stroke = { tool, points: [] };
  context.save();
  context.setTransform(view.scale, 0, 0, view.scale, view.offsetX, view.offsetY);
  segment(stroke.points.at(-1) ?? point, point, tool);
  context.restore();
  stroke.points.push(point);
  scheduleDraft();
}

function endPan() {
  if (!isPanning) return;
  const id = activePointerId;
  isPanning = false;
  activePointerId = null;
  if (id !== null && canvas.hasPointerCapture?.(id)) {
    canvas.releasePointerCapture(id);
  }
  pointer = null;
  updateCursor();
}

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  if (activeTool()) return;
  event.preventDefault();
  isPanning = true;
  activePointerId = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  panStart = { x: event.clientX, y: event.clientY };
  panViewStart = { offsetX: view.offsetX, offsetY: view.offsetY };
});

canvas.addEventListener('pointermove', event => {
  if (isPanning && event.pointerId === activePointerId) {
    const rect = canvas.getBoundingClientRect();
    const displayScale = canvas.width / rect.width;
    view.offsetX = panViewStart.offsetX + (event.clientX - panStart.x) * displayScale;
    view.offsetY = panViewStart.offsetY + (event.clientY - panStart.y) * displayScale;
    redraw();
    scheduleDraft();
    return;
  }
  if (event.pointerType === 'touch' && !event.isPrimary) return;
  pointer = screenToCanvas(event.clientX, event.clientY);
  mark(pointer);
  updateCursor();
});

function handlePointerUp(event) {
  if (isPanning && event.pointerId === activePointerId) {
    endPan();
  }
}

canvas.addEventListener('pointerup', handlePointerUp);
canvas.addEventListener('pointercancel', handlePointerUp);

canvas.addEventListener('pointerenter', event => {
  pointer = screenToCanvas(event.clientX, event.clientY);
  updateCursor();
});

canvas.addEventListener('pointerleave', () => {
  if (isPanning) return;
  finishStroke();
  pointer = null;
  updateCursor();
});

canvas.addEventListener('wheel', event => {
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = (event.clientX - rect.left) * canvas.width / rect.width;
  const sy = (event.clientY - rect.top) * canvas.height / rect.height;
  const oldScale = view.scale;
  const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
  const newScale = clamp(oldScale * factor, 1, 5);
  if (newScale === oldScale) return;
  view.offsetX = sx - (sx - view.offsetX) * (newScale / oldScale);
  view.offsetY = sy - (sy - view.offsetY) * (newScale / oldScale);
  view.scale = newScale;
  redraw();
  scheduleDraft();
  if (pointer) updateCursor();
}, { passive: false });

function moveStroke(from, to) {
  finishStroke();
  const item = from.pop();
  if (!item) return;
  to.push(item);
  redraw();
  scheduleDraft();
}

function encodePng(source) {
  return new Promise((resolve, reject) => {
    source.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png');
  });
}

function png() {
  const offscreen = document.createElement('canvas');
  offscreen.width = canvas.width;
  offscreen.height = canvas.height;
  const ctx = offscreen.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);
  for (const item of history) {
    segment(item.points[0], item.points[0], item.tool, ctx);
    for (let i = 1; i < item.points.length; i++) {
      segment(item.points[i - 1], item.points[i], item.tool, ctx);
    }
  }
  if (stroke) {
    segment(stroke.points[0], stroke.points[0], stroke.tool, ctx);
    for (let i = 1; i < stroke.points.length; i++) {
      segment(stroke.points[i - 1], stroke.points[i], stroke.tool, ctx);
    }
  }
  return encodePng(offscreen);
}

async function copy() {
  try {
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error('Clipboard unavailable');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': encodePng(canvas) })]);
    status.textContent = '画像をコピーしました。このチャットに貼り付けられます。';
  } catch {
    status.textContent = '画像コピーができません。PNG保存で画像を渡せます。';
  }
}

window.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const key = event.code;
  if (!(key in tools) && !['KeyS', 'KeyZ', 'KeyX', 'KeyC'].includes(key)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (key in tools) {
    finishStroke();
    held.add(key);
    if (pointer) mark(pointer);
    updateCursor();
  } else if (key === 'KeyZ') {
    moveStroke(history, undone);
  } else if (key === 'KeyX') {
    moveStroke(undone, history);
  } else if (key === 'KeyS') {
    saveDrawing();
  } else {
    void copy();
  }
});

window.addEventListener('keyup', event => {
  if (!held.has(event.code)) return;
  if (activeTool() === tools[event.code]) finishStroke();
  held.delete(event.code);
  updateCursor();
});

window.addEventListener('blur', () => {
  finishStroke();
  held.clear();
  pointer = null;
  endPan();
  updateCursor();
});

document.querySelector('#save').addEventListener('click', async () => {
  try {
    const url = URL.createObjectURL(await png());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sketchframe.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    status.textContent = 'PNGを保存できませんでした。';
  }
});

function commitSize() {
  const w = clamp(parseInt(widthInput.value, 10) || 1600, 1, 4096);
  const h = clamp(parseInt(heightInput.value, 10) || 900, 1, 4096);
  widthInput.value = w;
  heightInput.value = h;
  if (w === canvas.width && h === canvas.height) return;
  canvas.width = w;
  canvas.height = h;
  view = { scale: 1, offsetX: 0, offsetY: 0 };
  redraw();
  scheduleDraft();
}

widthInput.addEventListener('change', commitSize);
heightInput.addEventListener('change', commitSize);


const DRAFT_KEY = 'sketchframe_draft';
const SNAPSHOTS_KEY = 'sketchframe_snapshots';
const DEFAULT_TITLE = '新規作成';

const titleInput = document.querySelector('#draft-title');
const saveSelect = document.querySelector('#save-data');
const saveDrawingBtn = document.querySelector('#save-drawing');
const deleteDrawingBtn = document.querySelector('#delete-drawing');

let currentSavedId = null;
let draftTimer = null;


function serializeDraft() {
  return {
    title: titleInput.value.trim() || DEFAULT_TITLE,
    width: canvas.width,
    height: canvas.height,
    history: stroke ? [...history, stroke] : history,
    undone: stroke ? [] : undone,
    currentSavedId,
    view: { ...view },
  };
}

function restoreDrawing(draft) {
  const { width = 1600, height = 900, title = DEFAULT_TITLE, view: savedView } = draft;
  canvas.width = width;
  canvas.height = height;
  widthInput.value = width;
  heightInput.value = height;
  titleInput.value = title;
  currentSavedId = draft.currentSavedId ?? null;
  history.length = 0;
  undone.length = 0;
  for (const item of draft.history ?? []) history.push(item);
  for (const item of draft.undone ?? []) undone.push(item);
  stroke = null;
  held.clear();
  endPan();
  pointer = null;
  view = {
    scale: Number.isFinite(savedView?.scale) ? clamp(savedView.scale, 1, 5) : 1,
    offsetX: Number.isFinite(savedView?.offsetX) ? savedView.offsetX : 0,
    offsetY: Number.isFinite(savedView?.offsetY) ? savedView.offsetY : 0,
  };
  updateCursor();
  redraw();
}

function saveDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(serializeDraft()));
    return true;
  } catch {
    status.textContent = '下書きを保存できませんでした。';
    return false;
  }
}

function scheduleDraft() {
  if (draftTimer !== null) return;
  draftTimer = setTimeout(() => {
    draftTimer = null;
    saveDraft();
  }, 250);
}

function flushDraft() {
  if (draftTimer !== null) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  return saveDraft();
}


function loadSnapshots() {
  return JSON.parse(localStorage.getItem(SNAPSHOTS_KEY) ?? '{}');
}

function refreshSaveSelect(snapshots) {
  saveSelect.replaceChildren(new Option(DEFAULT_TITLE, ''));
  for (const [id, snapshot] of Object.entries(snapshots)) {
    saveSelect.add(new Option(snapshot.title, id));
  }
  updateSaveSelection();
}

function updateSaveSelection() {
  saveSelect.value = currentSavedId ?? '';
  deleteDrawingBtn.disabled = !saveSelect.value;
}

function saveDrawing() {
  finishStroke();
  try {
    const snapshots = loadSnapshots();
    const id = currentSavedId ?? crypto.randomUUID();
    const snapshot = { ...serializeDraft(), currentSavedId: id };
    snapshots[id] = snapshot;
    localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(snapshots));
    currentSavedId = id;
    titleInput.value = snapshot.title;
    refreshSaveSelect(snapshots);
    if (flushDraft()) status.textContent = '保存しました。';
  } catch {
    status.textContent = '保存データを書き込めませんでした。';
  }
}

function loadSnapshot(id) {
  try {
    const snapshot = id ? loadSnapshots()[id] : {};
    if (!snapshot) throw new Error('Missing snapshot');
    finishStroke();
    restoreDrawing(snapshot);
    updateSaveSelection();
    if (flushDraft()) status.textContent = id ? '保存データを開きました。' : '新しいラフを開きました。';
  } catch {
    updateSaveSelection();
    status.textContent = '保存データを開けませんでした。';
  }
}

function deleteDrawing() {
  if (!currentSavedId) return;
  try {
    const snapshots = loadSnapshots();
    delete snapshots[currentSavedId];
    localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(snapshots));
    currentSavedId = null;
    refreshSaveSelect(snapshots);
    if (flushDraft()) status.textContent = '保存データを削除しました。下書きは残っています。';
  } catch {
    status.textContent = '保存データを削除できませんでした。';
  }
}

deleteDrawingBtn.addEventListener('click', deleteDrawing);

titleInput.addEventListener('input', () => {
  scheduleDraft();
});

saveDrawingBtn.addEventListener('click', () => {
  saveDrawing();
});

saveSelect.addEventListener('change', () => {
  loadSnapshot(saveSelect.value);
});

window.addEventListener('pagehide', () => {
  finishStroke();
  flushDraft();
});


(function restoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      restoreDrawing(JSON.parse(raw));
    }
    refreshSaveSelect(loadSnapshots());
  } catch {
    status.textContent = '保存したラフを読み込めませんでした。';
  }
})();

redraw();
