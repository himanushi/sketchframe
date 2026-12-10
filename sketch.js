const canvas = document.querySelector('#paper');
const context = canvas.getContext('2d');
const cursor = document.querySelector('#cursor');
const status = document.querySelector('#status');
const tools = { KeyF: { width: 5, color: '#202824' }, KeyD: { width: 36, color: '#fff' } };
const history = [];
const undone = [];
const held = new Set();
let pointer = null;
let stroke = null;

function segment(from, to, tool) {
  context.strokeStyle = tool.color;
  context.fillStyle = tool.color;
  context.lineWidth = tool.width;
  context.lineCap = 'round';
  context.beginPath();
  if (from === to) {
    context.arc(to.x, to.y, tool.width / 2, 0, 2 * Math.PI);
    context.fill();
    return;
  }
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.stroke();
}

function redraw() {
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const item of history) {
    segment(item.points[0], item.points[0], item.tool);
    for (let i = 1; i < item.points.length; i++) {
      segment(item.points[i - 1], item.points[i], item.tool);
    }
  }
}

function finishStroke() {
  if (!stroke) return;
  history.push(stroke);
  undone.length = 0;
  stroke = null;
}

function activeTool() {
  return tools[[...held].at(-1)];
}

function updateCursor() {
  cursor.toggleAttribute('data-eraser', Boolean(pointer && activeTool() === tools.KeyD));
  if (!pointer) return;
  const scale = canvas.clientWidth / canvas.width;
  const width = tools.KeyD.width * scale;
  cursor.style.cssText = `left:${pointer.x * scale}px;top:${pointer.y * scale}px;width:${width}px;height:${width}px`;
}

function mark(point) {
  const tool = activeTool();
  if (!tool) return;
  if (!stroke) stroke = { tool, points: [] };
  segment(stroke.points.at(-1) ?? point, point, tool);
  stroke.points.push(point);
}

function track(event) {
  if (event.pointerType === 'touch' && !event.isPrimary) return;
  const bounds = canvas.getBoundingClientRect();
  pointer = {
    x: (event.clientX - bounds.left) * canvas.width / bounds.width,
    y: (event.clientY - bounds.top) * canvas.height / bounds.height,
  };
  mark(pointer);
  updateCursor();
}

canvas.addEventListener('pointermove', track);
canvas.addEventListener('pointerenter', track);
canvas.addEventListener('pointerleave', () => {
  finishStroke();
  pointer = null;
  updateCursor();
});

function moveStroke(from, to) {
  finishStroke();
  const item = from.pop();
  if (!item) return;
  to.push(item);
  redraw();
}

function png() {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png');
  });
}

async function copy() {
  try {
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error('Clipboard unavailable');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]);
    status.textContent = '画像をコピーしました。このチャットに貼り付けられます。';
  } catch {
    status.textContent = '画像コピーができません。PNG保存で画像を渡せます。';
  }
}

window.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const key = event.code;
  if (!(key in tools) && !['KeyA', 'KeyS', 'KeyC'].includes(key)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (key in tools) {
    finishStroke();
    held.add(key);
    if (pointer) mark(pointer);
    updateCursor();
  } else if (key === 'KeyA') {
    moveStroke(history, undone);
  } else if (key === 'KeyS') {
    moveStroke(undone, history);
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

redraw();
