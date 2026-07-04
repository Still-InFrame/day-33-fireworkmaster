![Fireworks Master — aim, launch, and time the perfect burst](./public/hero.png)

**Live:** https://fireworkmaster.100dayaichallenge.com

<sub>Product-concept mockup — a stylized representation of the app, not a literal screenshot.</sub>

# Fireworks Master

<!-- deploy.sh inserts a **Live:** line here automatically -->

A single-page browser game for July 4th and America's 250th. Aim a rocket into the night sky, launch it, and **time the burst at its apex** — the higher and more precise the pop, the more sky you fill. Chain different colors to build a combo multiplier, and hit a ×5 streak to trigger the **USA 250** finale that spells "250" across the sky in red, white, and blue. You've got 60 seconds. Beat your high score.

Built as Day 33 of my [100 Day AI Build Challenge](https://www.100dayaichallenge.com/share/savion) — one new app every day.

## How to play

- **Move** to aim — a dotted trajectory arc shows where your rocket will peak.
- **Click / tap** to launch from the bottom of the screen.
- **Click / tap again at the apex** to detonate. Nail the peak for a **PERFECT** bonus; wait too long and it auto-bursts with no bonus.
- **Chain different colors** in a row to build your combo. Repeat a color and the combo breaks.
- **Reach ×5** to set off the **USA 250** finale.

## Features

- Physics-based aim-and-launch with a live trajectory preview and apex ring
- Skill-based timing: manual apex detonation earns **PERFECT +50**
- Three firework types — spherical, willow, and crackle — with glowing additive trails and gravity
- Color-variety combo multiplier and a screen-spanning **USA 250** particle-text finale
- 60-second rounds with a last-10-seconds tension pulse and a big game-over finale
- High score saved locally (no account, no backend)
- Fully responsive with touch controls and mobile haptics
- Subtle Web Audio sound (launch whoosh, burst pop, crackle) with a mute toggle
- Respects `prefers-reduced-motion`

## Install

```bash
git clone https://github.com/Still-InFrame/day-33-fireworkmaster.git
cd day-33-fireworkmaster
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS · HTML5 Canvas · Web Audio API. Everything runs client-side — no backend, no database; the only persistence is the high score in `localStorage`.

---

Part of the [100 Day AI Build Challenge](https://www.100dayaichallenge.com/share/savion).
