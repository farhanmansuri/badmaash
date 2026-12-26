export const STORY_CHAPTERS = [
  {
    id: 1,
    title: 'Naya Sheher',
    desc: 'Meet Raju Bhai at Chai Point (Bazaar)',
    x: 18,
    z: 22,
    reward: 750,
    wantedOnComplete: 0,
    intro: [
      {
        speaker: 'Raju Bhai',
        role: 'Bazaar Boss',
        initials: 'RB',
        color: '#f59e0b',
        text: 'Aavi gaya BADMAASH? Aa sheher ma naam banavvu hoy to pehla Chai Point par aa.',
      },
      {
        speaker: 'You',
        role: 'Rookie',
        initials: 'BM',
        color: '#38bdf8',
        text: 'Samjhi gayo! Bike pakdi ne sidho pahonchu chhu.',
      },
    ],
    outro: [
      {
        speaker: 'Raju Bhai',
        role: 'Bazaar Boss',
        initials: 'RB',
        color: '#f59e0b',
        text: 'Saras! Garma-garam chai pi le. Have Bharat Petrol Pump par ek urgent parcel ready chhe.',
      },
    ],
  },
  {
    id: 2,
    title: 'Peheli Savari',
    desc: 'Pickup urgent parcel at Bharat Petrol Pump',
    x: 30,
    z: -24,
    reward: 1100,
    wantedOnComplete: 0,
    intro: [
      {
        speaker: 'Vikram',
        role: 'Supply Runner',
        initials: 'VK',
        color: '#22c55e',
        text: 'Bharat Petrol Pump par spare-part box ready chhe. Jaldi pahonch — Fast Bonus pan malse!',
      },
    ],
    outro: [
      {
        speaker: 'Vikram',
        role: 'Supply Runner',
        initials: 'VK',
        color: '#22c55e',
        text: 'Ek number timing! Have Ustad Karim tara wait kare chhe Badmaash Auto Garage ma.',
      },
    ],
  },
  {
    id: 3,
    title: 'Badmaash Garage',
    desc: 'Check in with Ustad Karim at Auto Garage',
    x: -30,
    z: -22,
    reward: 1250,
    wantedOnComplete: 0,
    intro: [
      {
        speaker: 'Ustad Karim',
        role: 'Master Mechanic',
        initials: 'UK',
        color: '#a855f7',
        text: 'Aav bhai! Gaadi ke Café Racer — badhu tuning kari daish. Seedha Garage bay par aav.',
      },
    ],
    outro: [
      {
        speaker: 'Ustad Karim',
        role: 'Master Mechanic',
        initials: 'UK',
        color: '#a855f7',
        text: 'Engine full tight! Have Meera no phone aavyo chhe — Sharma Dhaba par secret deal chhe.',
      },
    ],
  },
  {
    id: 4,
    title: 'Dhaba Deal',
    desc: 'Deliver briefcase to Sharma Dhaba (Caution!)',
    x: -18,
    z: 22,
    reward: 1500,
    wantedOnComplete: 1,
    intro: [
      {
        speaker: 'Meera',
        role: 'City Fixer',
        initials: 'MR',
        color: '#ec4899',
        text: 'Sharma Dhaba par deal ready chhe. Police najik chhe — hoshiyari thi deliver karje!',
      },
    ],
    outro: [
      {
        speaker: 'Meera',
        role: 'City Fixer',
        initials: 'MR',
        color: '#ec4899',
        text: 'Are baap re, Police alert thay gayi! Full speed ma East IT Plaza taraf nikal!',
      },
    ],
  },
  {
    id: 5,
    title: 'IT Plaza Escape',
    desc: 'Outrun police & reach East IT Plaza',
    x: 90,
    z: 0,
    reward: 2000,
    wantedOnComplete: 2,
    intro: [
      {
        speaker: 'Meera',
        role: 'City Fixer',
        initials: 'MR',
        color: '#ec4899',
        text: 'Sirens vagva mandya chhe! East IT Plaza par pahonch — rastama gaadi rukvi na joiye!',
      },
    ],
    outro: [
      {
        speaker: 'Raju Bhai',
        role: 'Bazaar Boss',
        initials: 'RB',
        color: '#f59e0b',
        text: 'Kamaal kari didhu BADMAASH! Have sheher tara naam thi olekhase. Aakhri mulaqat Central Park ma!',
      },
    ],
  },
  {
    id: 6,
    title: 'Apna Sheher',
    desc: 'Reach Central Park Plaza for the Finale',
    x: -30,
    z: 68,
    reward: 3500,
    wantedOnComplete: 0,
    clearWantedOnComplete: true,
    intro: [
      {
        speaker: 'Raju Bhai',
        role: 'Bazaar Boss',
        initials: 'RB',
        color: '#f59e0b',
        text: 'Aakhri checkpoint! Central Park Plaza par sab dost tara swagat mate ubha chhe.',
      },
    ],
    outro: [
      {
        speaker: 'Raju Bhai',
        role: 'Bazaar Boss',
        initials: 'RB',
        color: '#f59e0b',
        text: 'BADMAASH — Apni Marzi... Apna Sheher! Story Mode COMPLETE (+₹3,500)! Have Free Roam enjoy kar!',
      },
    ],
  },
];

export class StoryDirector {
  constructor() {
    this.el = document.getElementById('story-dialog');
    this.eyebrow = document.getElementById('sd-eyebrow');
    this.avatar = document.getElementById('sd-avatar');
    this.speaker = document.getElementById('sd-speaker');
    this.role = document.getElementById('sd-role');
    this.text = document.getElementById('sd-text');
    this.nextBtn = document.getElementById('sd-next');
    this.skipBtn = document.getElementById('sd-skip');

    this.queue = [];
    this.activeChapterLabel = '';
    this.onFinish = null;
    this.active = false;

    if (this.nextBtn) {
      this.nextBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.advance();
      });
    }
    if (this.skipBtn) {
      this.skipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.finish();
      });
    }
  }

  playLines(chapterLabel, lines, onFinish = null) {
    if (!this.el || !lines || lines.length === 0) {
      if (onFinish) onFinish();
      return;
    }
    this.activeChapterLabel = chapterLabel;
    this.queue = lines.slice();
    this.onFinish = onFinish;
    this.active = true;
    this.el.classList.remove('hidden');
    requestAnimationFrame(() => this.el.classList.add('open'));
    this.renderCurrent();
  }

  renderCurrent() {
    const line = this.queue[0];
    if (!line) {
      this.finish();
      return;
    }
    if (this.eyebrow) this.eyebrow.textContent = this.activeChapterLabel;
    if (this.speaker) this.speaker.textContent = line.speaker;
    if (this.role) this.role.textContent = line.role;
    if (this.text) this.text.textContent = line.text;
    if (this.avatar) {
      this.avatar.textContent = line.initials || 'BM';
      this.avatar.style.borderColor = line.color || '#f5a623';
      this.avatar.style.color = line.color || '#fde68a';
    }
    if (this.nextBtn) {
      this.nextBtn.textContent = this.queue.length > 1 ? 'NEXT ▶' : 'GO ▶';
    }
  }

  advance() {
    if (!this.active) return;
    this.queue.shift();
    if (this.queue.length === 0) {
      this.finish();
    } else {
      this.renderCurrent();
    }
  }

  finish() {
    this.active = false;
    this.queue = [];
    const cb = this.onFinish;
    this.onFinish = null;
    if (this.el) {
      this.el.classList.remove('open');
      setTimeout(() => {
        if (!this.active) this.el.classList.add('hidden');
      }, 180);
    }
    if (cb) cb();
  }
}
