(() => {
  const find = selector => document.querySelector(selector);
  const cover = find('.cover');
  const stage = find('.airspace');
  const carrier = find('.carrier');
  const waiting = find('.waiting');
  const launch = find('.launch');
  const caption = find('.flight-caption');
  const motionButton = find('.motion');
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  let manuallyPaused = false;
  let flight = null;
  let illustration = null;
  let photograph = null;
  const still = () => manuallyPaused || motionPreference.matches;
  const number = index => String(index + 1).padStart(2, '0');

  function updateMotion() {
    document.documentElement.classList.toggle('motion-paused', still());
    motionButton.setAttribute('aria-pressed', String(still()));
    motionButton.disabled = motionPreference.matches;
    motionButton.title = motionPreference.matches ? 'Движение отключено в настройках устройства' : still() ? 'Продолжить анимацию' : 'Приостановить анимацию';
    motionButton.firstElementChild.textContent = still() ? '▶' : 'Ⅱ';
    if (still()) {
      cover.style.removeProperty('--scene-x');
      cover.style.removeProperty('--scene-y');
      flight?.finish();
      illustration?.finish();
      photograph?.finish();
    }
  }
  motionButton.addEventListener('click', () => {
    manuallyPaused = !manuallyPaused;
    updateMotion();
  });
  motionPreference.addEventListener('change', updateMotion);
  updateMotion();

  for (let i = 0; i < 26; i++) {
    const star = document.createElement('i');
    star.style.setProperty('--x', ((i * 43 + 17) % 97) + '%');
    star.style.setProperty('--y', ((i * 29 + 3) % 64) + '%');
    star.style.setProperty('--delay', (-i * 0.41) + 's');
    find('.stars').append(star);
  }
  const orbit = find('.orbit');
  for (let step = 0; step < 29; step++) {
    const angle = (27 + 6.3 * step) * Math.PI / 180;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    const dot = document.createElement('i');
    dot.style.left = (50 + 47*x + 5*y) + '%';
    dot.style.top = (50 - 30*x + 40*y) + '%';
    dot.style.transform = 'rotate(' + Math.atan2(0.45*(30*y + 40*x), -47*y + 5*x) + 'rad)';
    orbit.append(dot);
  }
  const skySwitch = find('.sky-switch');
  skySwitch.addEventListener('click', () => {
    skySwitch.setAttribute('aria-pressed', String(cover.classList.toggle('night')));
  });
  cover.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || still()) return;
    const rect = cover.getBoundingClientRect();
    cover.style.setProperty('--scene-x', (0.5 - (event.clientX - rect.left) / rect.width) * 12 + 'px');
    cover.style.setProperty('--scene-y', (0.5 - (event.clientY - rect.top) / rect.height) * 8 + 'px');
  });
  cover.addEventListener('pointerleave', () => {
    cover.style.removeProperty('--scene-x');
    cover.style.removeProperty('--scene-y');
  });

  async function fly(frames, duration) {
    if (still() || !carrier.animate) return;
    flight = carrier.animate(frames, {duration, easing:'ease-in-out', fill:'forwards'});
    await flight.finished;
  }
  launch.addEventListener('click', async () => {
    if (launch.getAttribute('aria-disabled') === 'true') return;
    launch.setAttribute('aria-disabled', 'true');
    stage.classList.remove('picked', 'delivered');
    const start = carrier.getBoundingClientRect();
    const target = waiting.getBoundingClientRect();
    const dx = Math.round(target.left + target.width / 2 - start.left - start.width * 0.79);
    const dy = Math.round(target.top + target.height / 2 - start.top - start.height * 0.46);
    const meet = 'translate(' + dx + 'px,' + dy + 'px) rotate(-8deg) scale(.92)';
    const nest = 'translate(' + Math.round(-start.width * .26) + 'px,16%) rotate(9deg) scale(.62)';
    caption.textContent = 'Курс на пухляша…';
    try {
      await fly([{transform:'none'}, {transform:meet}], 940);
      stage.classList.add('picked');
      caption.textContent = 'Пассажир на борту!';
      flight?.cancel();
      await fly([{transform:meet}, {transform:nest, offset:.7}, {transform:nest}], 1230);
      stage.classList.replace('picked', 'delivered');
      caption.textContent = 'Пухляш дома!';
      flight?.cancel();
      await fly([{transform:nest}, {transform:'none'}], 550);
    } finally {
      flight?.cancel();
      flight = null;
      find('.launch-label').textContent = 'Ещё один вылет';
      launch.setAttribute('aria-disabled', 'false');
    }
  });

  const dragons = [
  {
    "id": "bubble",
    "name": "Пузырёк",
    "unlockLevel": 0,
    "personality": "Пытается выглядеть грозным, но улыбается после каждого спасения.",
    "ability": "Мыльная страховка",
    "abilityDescription": "Щит на 2,4 секунды блокирует один удар по тебе или по пассажиру. Ветер продолжает действовать."
  },
  {
    "id": "ember",
    "name": "Искорка",
    "unlockLevel": 6,
    "personality": "Жарит зефир и считает слегка подгоревший самым вкусным.",
    "ability": "Тёплый выдох",
    "abilityDescription": "Выдыхает тепло вперёд. Сжигает сухую паутину и будит тепловые цветы, создавая подъёмный поток."
  },
  {
    "id": "drop",
    "name": "Капля",
    "unlockLevel": 16,
    "personality": "Устраивает купальню в любой миске. Даже если это чашка Пыха.",
    "ability": "Прохладный импульс",
    "abilityDescription": "На пять секунд охлаждает близкие гейзеры и паровые источники."
  },
  {
    "id": "rustle",
    "name": "Шелест",
    "unlockLevel": 26,
    "personality": "Запускает воздушных змеев и постоянно путается в ленточках.",
    "ability": "Попутный порыв",
    "abilityDescription": "Сдвигает лёгкие ящики и на четыре секунды ослабляет ветер для всей цепочки."
  },
  {
    "id": "thunder",
    "name": "Громик",
    "unlockLevel": 36,
    "personality": "Включает гирлянду одним чихом, потом делает вид, что так и задумано.",
    "ability": "Искровой ключ",
    "abilityDescription": "Переключает близкий механизм: открывает створки и разворачивает связанные вентиляторы."
  },
  {
    "id": "luna",
    "name": "Луна",
    "unlockLevel": 46,
    "personality": "Засыпает в самых неподходящих корзинах и видит удивительные сны.",
    "ability": "Лунный шаг",
    "abilityDescription": "На 2,6 секунды пропускает Луну и её цепочку сквозь отмеченные лунные завесы."
  }
];
  const tints = ['#c3ca8d','#e3b18a','#a7d2c2','#c9b2d8','#a1b7d0','#d3c3e3'];
  const roster = [...document.querySelectorAll('[data-dragon]')];
  roster.forEach((button, index) => {
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      const dragon = dragons.find(item => item.id === button.dataset.dragon);
      roster.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      const portrait = find('#portrait');
      portrait.src = 'art/face-' + dragon.id + '.webp';
      portrait.alt = 'Дракон ' + dragon.name;
      find('.specimen').style.setProperty('--tint', tints[index]);
      find('#plate-count').textContent = number(index) + ' / 06';
      find('#entry-level').textContent = dragon.unlockLevel ? 'С ' + dragon.unlockLevel + '-го уровня' : 'С первого вылета';
      find('#entry-name').textContent = dragon.name;
      find('#entry-personality').textContent = dragon.personality;
      find('#entry-ability').textContent = dragon.ability;
      find('#entry-power').textContent = dragon.abilityDescription;
      illustration?.cancel();
      if (!still() && portrait.animate) illustration = portrait.animate([
        {transform:'translateY(12px) rotate(-6deg)', opacity:.4},
        {transform:'none', opacity:1}
      ], {duration:420, easing:'ease-out'});
    });
  });
  const photos = [...document.querySelectorAll('[data-photo]')];
  const descriptions = {
    lagoon:'Полёт над лагуной между гейзерами',
    garden:'Спасение пухляша в саду парящих островов',
    atelier:'Экран выбора наряда в островном ателье'
  };
  photos.forEach((button, index) => {
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      photos.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      const id = button.dataset.photo;
      const shot = find('#photo');
      shot.src = id + '.webp';
      shot.alt = descriptions[id];
      find('#photo-link').href = shot.src;
      find('#photo-title').textContent = button.querySelector('span:nth-child(2)').textContent;
      find('#photo-count').textContent = number(index) + ' / 03';
      photograph?.cancel();
      if (!still() && shot.animate) photograph = shot.animate([
        {opacity:.55, transform:'scale(1.035)'}, {opacity:1, transform:'none'}
      ], {duration:380, easing:'ease-out'});
    });
  });
  document.documentElement.classList.add('enhanced');
})();
