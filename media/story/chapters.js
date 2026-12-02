const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');

for (const figure of document.querySelectorAll('.motivation-card figure')) {
  const video = figure.querySelector('video');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'clip-toggle';
  let inView = false;
  let manualPlayback = null;

  function updatePlayback() {
    if (inView && !document.hidden && (manualPlayback ?? !motionPreference.matches)) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }
  function updateLabel() {
    const action = video.paused ? 'Play' : 'Pause';
    toggle.textContent = action;
    toggle.setAttribute('aria-label', action + ' ' + figure.querySelector('figcaption span').textContent);
  }
  toggle.addEventListener('click', () => {
    manualPlayback = video.paused;
    if (manualPlayback) video.play().catch(() => {});
    else video.pause();
  });
  video.addEventListener('play', updateLabel);
  video.addEventListener('pause', updateLabel);
  video.controls = false;
  figure.querySelector('figcaption').append(toggle);
  updateLabel();
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }, { threshold: .15 }).observe(video);
  document.addEventListener('visibilitychange', updatePlayback);
  motionPreference.addEventListener('change', updatePlayback);
}

const framework = document.querySelector('.pipeline');
const controls = [...framework.querySelectorAll('button[aria-controls]')];
const panels = [...framework.querySelectorAll('.pipeline-case')];
let pinned = null;

function showModule(id) {
  for (const control of controls) {
    const active = control.getAttribute('aria-controls') === id;
    control.classList.toggle('active', active);
    control.setAttribute('aria-pressed', String(active));
  }
  for (const panel of panels) {
    panel.hidden = panel.id !== id;
    if (panel.hidden) panel.querySelector('video')?.pause();
  }
}

for (const control of controls) {
  const id = control.getAttribute('aria-controls');
  control.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') showModule(id);
  });
  control.addEventListener('focus', () => showModule(id));
  control.addEventListener('click', () => {
    pinned = id;
    showModule(id);
  });
}
function restoreSelection() {
  const focused = framework.querySelector('button:focus-visible');
  showModule(focused?.getAttribute('aria-controls') || pinned || panels[0].id);
}
framework.addEventListener('pointerleave', restoreSelection);
framework.addEventListener('focusout', event => {
  if (!framework.contains(event.relatedTarget)) showModule(pinned || panels[0].id);
});
framework.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    pinned = null;
    showModule(panels[0].id);
  }
});
for (const hidden of framework.querySelectorAll('[data-pipeline-controls]')) hidden.hidden = false;
showModule(panels[0].id);
