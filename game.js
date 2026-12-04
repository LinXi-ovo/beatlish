const tracks = [
  { bpm: 92, words: [
    ['apple','苹果'],['cloud','云'],['river','河流'],['bread','面包'],
    ['window','窗户'],['garden','花园'],['ticket','票'],['pencil','铅笔'],
    ['bridge','桥'],['mirror','镜子'],['forest','森林'],['shadow','影子']
  ] },
  { bpm: 116, words: [
    ['glimpse','瞥见'],['wander','漫游'],['hesitate','犹豫'],['whisper','低语'],
    ['vanish','消失'],['gather','聚集'],['bloom','开花'],['linger','逗留'],
    ['reveal','揭示'],['borrow','借入'],['measure','测量'],['restore','恢复']
  ] }
];

const byId = id => document.getElementById(id);
const keys = [...document.querySelectorAll('[data-lane]')];
const trackButtons = [...document.querySelectorAll('[data-track]')];
const noteLayer = byId('notes');
const board = byId('board');
const hitWindow = 0.19;
let selection = 0;
let state = 'idle';
let audio, master, songBus;
let chart = [], index = 0, score = 0, combo = 0, best = 0;
let beat, origin, pausedAt, nextStep, frame;
let muted = false;
let activeNotes = [];
const voiceIntervals = [0, 3, 7, 10, 7, 3, 12, 7];

function tone(time, frequency, duration, volume, type, endFrequency = frequency) {
  const osc = audio.createOscillator();
  const envelope = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, time);
  osc.frequency.exponentialRampToValueAtTime(endFrequency, time + duration);
  envelope.gain.setValueAtTime(0.001, time);
  envelope.gain.linearRampToValueAtTime(volume, time + 0.005);
  envelope.gain.exponentialRampToValueAtTime(0.001, time + duration);
  osc.connect(envelope).connect(songBus);
  osc.start(time);
  osc.stop(time + duration);
}

function scheduleMusic() {
  const end = chart.at(-1).time + beat;
  while (nextStep * beat / 2 <= end && origin + nextStep * beat / 2 < audio.currentTime + 0.12) {
    const step = nextStep++;
    const time = origin + step * beat / 2;
    if (time < audio.currentTime) continue;
    const root = (selection ? 98 : 110) * [1, 0.84, 0.75, 0.89][Math.floor(step / 8) % 4];
    if (step % 4 === 0) tone(time, 128, 0.22, 0.30, 'sine', 43);
    if (step % 4 === 2) tone(time, 184, 0.11, 0.13, 'triangle', 76);
    tone(time, step % 2 ? 1200 : 2100, 0.045, 0.035, 'triangle', 660);
    tone(time, root * 2 ** (voiceIntervals[step % 8] / 12), beat * 0.65, 0.10, 'triangle');
    if (step % 2 === 0) tone(time, root * 2, beat * 0.31, 0.057, 'sine');
  }
}

function prepareChart(words) {
  const lanes = [1, 3, 0, 2, 3, 1, 2, 0, 2, 1, 3, 0];
  return words.map(([word, meaning], i) => {
    const lane = lanes[i];
    const options = [1, 5, 8].map(offset => words[(i + offset) % words.length][1]);
    options.splice(lane, 0, meaning);
    return { word, meaning, lane, options, time: (4 + i * 4) * beat, outcome: null };
  });
}

function paintHud() {
  byId('score').textContent = String(score).padStart(5, '0');
  byId('combo').textContent = combo;
  byId('progress').textContent = index + ' / ' + (chart.length || tracks[selection].words.length);
}

function clearPrompt() {
  activeNotes = [];
  noteLayer.replaceChildren();
  keys.forEach(key => { key.lastElementChild.textContent = '—'; });
}

function showQuestion(question) {
  byId('word').textContent = question.word;
  keys.forEach((key, lane) => {
    key.lastElementChild.textContent = question.options[lane];
    const note = document.createElement('div');
    note.className = 'note';
    note.style.left = (lane * 25 + 2.5) + '%';
    noteLayer.append(note);
    activeNotes.push(note);
  });
}

function updateControls() {
  const playing = state === 'playing' || state === 'paused';
  byId('pause').disabled = !playing;
  byId('pause').textContent = state === 'paused' ? '继续' : '暂停';
  byId('start').textContent = playing || state === 'ended' ? '重新演奏  ↻' : '开始演奏  ▶';
  trackButtons.forEach(button => { button.disabled = playing; });
}

function finish() {
  state = 'ended';
  updateControls();
  byId('word').textContent = 'Finished!';
  const hits = chart.filter(question => question.outcome === 'Perfect' || question.outcome === 'Good').length;
  byId('summary').textContent = '有效击中 ' + hits + ' / ' + chart.length + ' · 最高连击 ' + best;
  const review = chart.filter(question => question.outcome !== 'Perfect' && question.outcome !== 'Good')
    .map(question => {
      const item = document.createElement('li');
      item.textContent = question.word + ' · ' + question.meaning + '（' + question.outcome + '）';
      return item;
    });
  byId('review').replaceChildren(...review);
  byId('result').hidden = false;
}

function settle(outcome) {
  const question = chart[index++];
  question.outcome = outcome;
  const points = { Perfect: 1000, Good: 650 }[outcome] || 0;
  score += points;
  combo = points ? combo + 1 : 0;
  best = Math.max(best, combo);
  byId('feedback').textContent = points ? outcome : outcome + ' · ' + question.meaning;
  clearPrompt();
  paintHud();
  if (index === chart.length) finish();
}

function tick() {
  if (state !== 'playing') return;
  const time = audio.currentTime - origin;
  scheduleMusic();
  while (chart[index] && time - chart[index].time > hitWindow) settle('漏击');
  if (state !== 'playing') return;
  const question = chart[index];
  const travel = beat * 3.4;
  const remaining = question.time - time;
  if (remaining <= travel) {
    if (!activeNotes.length) showQuestion(question);
    const lineCenter = board.clientHeight - 25;
    const top = lineCenter - 7 - remaining / travel * lineCenter;
    activeNotes.forEach(note => { note.style.transform = 'translateY(' + top + 'px)'; });
  }
  frame = requestAnimationFrame(tick);
}

async function start() {
  byId('start').disabled = true;
  try {
    if (!audio) {
      audio = new AudioContext();
      master = audio.createGain();
      master.gain.value = muted ? 0 : 0.75;
      master.connect(audio.destination);
    }
    await audio.resume();
    cancelAnimationFrame(frame);
    if (songBus) songBus.disconnect();
    songBus = audio.createGain();
    songBus.connect(master);
    const track = tracks[selection];
    beat = 60 / track.bpm;
    origin = audio.currentTime + 0.08;
    nextStep = index = score = combo = best = 0;
    chart = prepareChart(track.words);
    clearPrompt();
    paintHud();
    byId('result').hidden = true;
    byId('word').textContent = 'Ready?';
    byId('feedback').textContent = '听节拍，准备击打';
    state = 'playing';
    updateControls();
    tick();
  } catch {
    byId('feedback').textContent = '音频启动失败，请重新点击开始';
  } finally {
    byId('start').disabled = false;
  }
}

function togglePause() {
  if (state === 'playing') {
    pausedAt = audio.currentTime;
    state = 'paused';
    songBus.disconnect();
    cancelAnimationFrame(frame);
    byId('feedback').textContent = '已暂停';
  } else if (state === 'paused') {
    const songTime = pausedAt - origin;
    origin += audio.currentTime - pausedAt;
    nextStep = Math.max(0, Math.ceil(songTime / (beat / 2)));
    songBus = audio.createGain();
    songBus.connect(master);
    state = 'playing';
    byId('feedback').textContent = '';
    tick();
  }
  updateControls();
}

function hit(lane) {
  if (state !== 'playing') return;
  const key = keys[lane];
  key.classList.add('active');
  setTimeout(() => key.classList.remove('active'), 120);
  const question = chart[index];
  const error = Math.abs(audio.currentTime - origin - question.time);
  if (error > hitWindow) return;
  if (lane !== question.lane) settle('选错词义');
  else settle(error <= 0.075 ? 'Perfect' : 'Good');
}

trackButtons.forEach((button, i) => button.addEventListener('click', () => {
  selection = i;
  trackButtons.forEach((track, j) => track.setAttribute('aria-pressed', String(i === j)));
}));
keys.forEach((key, lane) => key.addEventListener('click', event => {
  if (event.detail === 0) hit(lane);
}));
keys.forEach((key, lane) => key.addEventListener('pointerdown', event => {
  if (event.button === 0) hit(lane);
}));
document.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
  const lane = ['KeyD', 'KeyF', 'KeyJ', 'KeyK'].indexOf(event.code);
  if (lane !== -1) hit(lane);
  if (event.code === 'Escape') togglePause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'playing') togglePause();
});
byId('start').addEventListener('click', start);
byId('pause').addEventListener('click', togglePause);
byId('mute').addEventListener('click', () => {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.75;
  byId('mute').textContent = muted ? '♫ 音乐关闭' : '♫ 音乐开启';
  byId('mute').setAttribute('aria-pressed', String(muted));
});

