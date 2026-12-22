function main(tank, arena) {

    // =========================================================================
    // INVICTUS - "the undefeated"
    //
    // Doctrine: you cannot lose a fight you never take.
    //  1. Track every missile in the air and steer along the direction that
    //     clears ALL of them at once (12-way escape planner, committed sides).
    //  2. Stand perfectly still whenever the enemy provably cannot land a
    //     shot on us in time (speed === 0 regenerates energy), so the
    //     9999-iteration timeout always finds us with more energy.
    //  3. Fire only positive-expected-value shots: a cheap fast cadence
    //     against dodgers, full power against the stationary and the dying.
    //  4. Radar reads the enemy gun heat - we know when shots are impossible.
    // Interacts with the game exclusively via the tank/arena objects.
    // =========================================================================

    const R = tank.retained;
    const it = tank.iteration;
    const W = arena.width / 2;
    const H = arena.height / 2;

    // ---------------------------------------------------------------- helpers
    const na = (a) => {
        a %= 360;
        if (a > 180) a -= 360;
        if (a < -180) a += 360;
        return a;
    };
    const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

    // ---------------------------------------------------------------- init
    if (!R.init) {
        R.init = true;
        R.eHist = [];
        R.eVx = 0;
        R.eVy = 0;
        R.eTurn = 0;
        R.eHeading = 0;
        R.eSpd = 0;
        R.eLast = null;
        R.mis = {};
        R.enemyShots = 0;
        R.eLastShotIt = -9999;
        R.eShotGaps = []; // recent intervals between enemy launches
        R.strafe = Math.random() < 0.5 ? 1 : -1;
        R.nextFlip = 40 + Math.random() * 40;
        R.prevHeat = 0;
        R.lastSweep = 0;
        R.sweepUntil = -1;
        R.paranoidUntil = -1;
        R.lead = 0.9;
        R.lastShot = -999;
        R.pu = null;
        R.myX = tank.x;
        R.myY = tank.y;
        R.myVx = 0;
        R.myVy = 0;
        tank.color = "#1a1a2e";
        tank.fillColor = "#c9a227";
        tank.treadColor = "#3d3d5c";
        tank.gunColor = "#c9a227";
        tank.radarColor = "#00e5ff";
        tank.victoryMessage = "Inevitable.";
    }

    // Own true velocity from position deltas (actualSpeed lags the throttle)
    R.myVx = tank.x - R.myX;
    R.myVy = tank.y - R.myY;
    R.myX = tank.x;
    R.myY = tank.y;

    // ---- dev telemetry (read from the console; costs nothing in play) ----
    if (!R.dbg) R.dbg = {
        frozen: 0,
        moving: 0,
        hitFrozen: 0,
        hitMoving: 0,
        hitBlind: 0,
        hitSeen: 0,
        warnSum: 0,
        staleSum: 0,
        staleMax: 0,
        dSum: 0,
        n: 0,
        threatsNow: 0,
        eShotsSeen: 0,
        heatJumps: 0,
        bThreat: 0,
        bBolt: 0,
        bKite: 0,
        bSerp: 0,
        bClose: 0,
        bFreeze: 0,
        bOther: 0,
        shots: 0,
        spent: 0,
        collDmg: 0,
        threatTicks: 0
    };
    const D = R.dbg;
    D.n++;
    if (tank.missileCollision) {
        if (R.wasFrozen) D.hitFrozen++;
        else D.hitMoving++;
        if ((R.threatAge === undefined ? 999 : it - R.threatAge) <= 2) {
            D.hitSeen++;
            D.warnSum += R.threatWarn || 0;
        } else D.hitBlind++;
    }
    if (tank.tankCollision) D.collDmg += tank.tankCollision.damage || 0;
    if (tank.wallCollision) D.collDmg += tank.wallCollision.damage || 0;

    // ---------------------------------------------------------------- enemy tracking
    const seen = tank.detectedTanks && tank.detectedTanks[0];
    if (seen) {
        const prev = R.eHist[R.eHist.length - 1];
        if (prev && it > prev.it) {
            const dt = it - prev.it;
            const dvx = (seen.x - prev.x) / dt;
            const dvy = (seen.y - prev.y) / dt;
            if (Math.hypot(dvx, dvy) < 6) { // ignore collision teleports
                R.eVx = 0.6 * dvx + 0.4 * R.eVx;
                R.eVy = 0.6 * dvy + 0.4 * R.eVy;
                const spd = Math.hypot(R.eVx, R.eVy);
                if (spd > 0.15) {
                    const hd = Math.atan2(R.eVy, R.eVx) * DEGREES;
                    if (R.eSpd > 0.15) R.eTurn = clamp(0.5 * na(hd - R.eHeading) / dt + 0.5 * R.eTurn, -11, 11);
                    R.eHeading = hd;
                }
                R.eSpd = spd;
            }
        }
        R.eHist.push({
            x: seen.x,
            y: seen.y,
            it: it
        });
        if (R.eHist.length > 10) R.eHist.shift();
        R.eLast = {
            x: seen.x,
            y: seen.y,
            it: it,
            energy: seen.energy,
            gunHeat: seen.gunHeat
        };
    }

    let E = null;
    let eStale = 9999;
    if (R.eLast) {
        eStale = it - R.eLast.it;
        const drift = Math.min(eStale, 12);
        E = {
            x: R.eLast.x + R.eVx * drift,
            y: R.eLast.y + R.eVy * drift,
            energy: R.eLast.energy,
            gunHeat: Math.max(0, R.eLast.gunHeat - 10 * eStale),
        };
        E.d = tank.distanceTo(E.x, E.y);
        E.angle = tank.angleTo(E.x, E.y);
    }
    const enemyFast = R.eSpd > 2.7;

    // ---------------------------------------------------------------- missile tracking
    for (const k in R.mis) {
        const m = R.mis[k];
        const steps = it - m.it;
        if (steps > 0) {
            m.x += Math.cos(m.aim * RADIANS) * MISSILE_SPEED * steps;
            m.y += Math.sin(m.aim * RADIANS) * MISSILE_SPEED * steps;
            m.energy -= steps;
            m.it = it;
        }
    }
    (tank.detectedMissiles || []).forEach((m) => {
        const key = m.ownerIndex + "_" + m.id + "_" + Math.round(m.aim);
        if (!R.mis[key]) {
            R.enemyShots++;
            if (R.eLastShotIt > -9000) {
                R.eShotGaps.push(it - R.eLastShotIt);
                if (R.eShotGaps.length > 8) R.eShotGaps.shift();
            }
            R.eLastShotIt = it;
            R.mis[key] = {
                x: m.x,
                y: m.y,
                aim: m.aim,
                energy: m.energy,
                size: m.size,
                it: it,
                side: 0,
                jitter: (Math.random() - 0.5) * 24
            };
        } else {
            const t = R.mis[key];
            t.x = m.x;
            t.y = m.y;
            t.energy = m.energy;
            t.size = m.size;
            t.it = it;
        }
    });
    for (const k in R.mis) {
        const m = R.mis[k];
        if (Math.abs(m.x) > W + 12 || Math.abs(m.y) > H + 12 || m.energy < -60) {
            delete R.mis[k];
            continue;
        }
        const ux = Math.cos(m.aim * RADIANS),
            uy = Math.sin(m.aim * RADIANS);
        const along = (tank.x - m.x) * ux + (tank.y - m.y) * uy;
        if (along < -16) delete R.mis[k];
    }

    // Threats: missiles whose fixed line passes near us soon
    const threats = [];
    for (const k in R.mis) {
        const m = R.mis[k];
        const ux = Math.cos(m.aim * RADIANS),
            uy = Math.sin(m.aim * RADIANS);
        const relx = tank.x - m.x,
            rely = tank.y - m.y;
        const along = relx * ux + rely * uy;
        if (along < -8) continue;
        const lat = relx * -uy + rely * ux;
        const danger = (m.size || 1) * 2 + tank.size + 4;
        const tImpact = Math.max(1, along / MISSILE_SPEED);
        // Geometry, not fear: react only to lines that intersect us, and
        // only once the impact is near enough that we must start moving now.
        // Everything else is the enemy donating energy to the void.
        const need = Math.max(0, danger + 4 - Math.abs(lat));
        const clearTicks = need / MAX_ACTUAL_SPEED + 4;
        const entry = Math.abs(lat) < danger + (tImpact < 8 ? 4 : 1);
        const active = m.active && Math.abs(lat) < danger + 4; // deadband exit
        if ((entry || active) && tImpact < clearTicks + 7) {
            m.active = true;
            if (!m.side) m.side = lat > 1 ? 1 : lat < -1 ? -1 : R.strafe; // commit once
            threats.push({
                m,
                ux,
                uy,
                nx: -uy,
                ny: ux,
                lat,
                danger,
                tImpact
            });
        } else {
            m.active = false;
        }
    }
    threats.sort((a, b) => a.tImpact - b.tImpact);
    if (threats.length > 0) {
        if (R.threatAge === undefined || it - R.threatAge > 3) R.threatWarn = threats[0].tImpact; // first warning
        R.threatAge = it;
        D.threatsNow = threats.length;
    }

    // Enemy fire cadence: sprayers never leave a safe window to stand still in
    const avgGap = R.eShotGaps.length >= 3 ? R.eShotGaps.reduce((s, g) => s + g, 0) / R.eShotGaps.length : 999;
    const recentlyShooting = it - R.eLastShotIt < 400;

    // ---------------------------------------------------------------- powerup intel
    if (tank.detectedPowerups && tank.detectedPowerups.length > 0) {
        const p = tank.detectedPowerups[0];
        R.pu = {
            x: p.x,
            y: p.y,
            type: p.type,
            it: it
        };
    }
    if (tank.powerupCollected) R.pu = null;
    if (R.pu) {
        if (it - R.pu.it > 600) R.pu = null;
        else if (E && eStale < 3 && dist(E.x, E.y, R.pu.x, R.pu.y) < tank.size * 3) {
            if (R.pu.type === "airstrike") R.paranoidUntil = it + 450;
            // They are anchored on the pickup point right now: snap shot.
            R.snapAt = {
                x: R.pu.x,
                y: R.pu.y,
                until: it + 3
            };
            R.pu = null;
        }
    }
    const paranoid = it < R.paranoidUntil;

    // ---------------------------------------------------------------- fight phases
    const allMine = Object.values(tank.missiles || {});
    const myHits = allMine.filter(m => m.hit).length;
    const remaining = MAX_ITERATIONS - it;
    const conserve = remaining < (MAX_TANK_ENERGY - tank.energy) * 1.2 + 180;
    const insurance = it > 8200 && it < 9150 && myHits === 0 && R.enemyShots < 3 && tank.energy > 880 && !!E;
    // Bunker: wounded tanks stop trading and go full survivalist until the
    // regen brings them back. Hysteresis so we don't flap at the boundary.
    if (R.bunker && tank.energy > 640) R.bunker = false;
    if (!R.bunker && tank.energy < 400 && E && E.energy > tank.energy + 120) R.bunker = true;

    // ---------------------------------------------------------------- strafe clock
    // Random flips defeat movement predictors - but NEVER flip mid-dodge.
    if (threats.length === 0) {
        if (it > R.nextFlip) {
            R.strafe = -R.strafe;
            R.nextFlip = it + 14 + Math.random() * 30;
        }
        if (E && R.prevHeat >= 30 && E.gunHeat < 30 && Math.random() < 0.6) R.strafe = -R.strafe;
    } else {
        R.nextFlip = it + 10 + Math.random() * 20;
    }
    R.prevHeat = E ? E.gunHeat : 0;

    // ---------------------------------------------------------------- movement
    // A) Threats inbound: score 12 escape directions against every missile
    //    line, walls, and the enemy hull - drive the best one flat out.
    // B) No threats: orbit / kite inside the range band, or camp when the
    //    enemy gun is provably unable to reach us in time.

    let moveAngle = null; // absolute heading to drive (null = stand still)
    let throttle = 1;       

    const myV = Math.hypot(R.myVx, R.myVy);

    if (threats.length > 0) {
        D.bThreat++;
        let best = null;
        let keepScore = null;
        for (let c = 0; c < 12; c++) {
            const cand = c * 30;
            const cx = Math.cos(cand * RADIANS),
                cy = Math.sin(cand * RADIANS);
            // Momentum: projected current speed along candidate, accel 0.48/tick
            const v0 = Math.max(0, R.myVx * cx + R.myVy * cy);
            let score = 0;
            let worst = 999;
            for (const t of threats) {
                // displacement we can manage before this missile arrives
                const ti = t.tImpact;
                let disp = 0,
                    v = v0;
                for (let s = 0; s < Math.min(ti, 26); s++) {
                    v = Math.min(MAX_ACTUAL_SPEED, v + TANK_ACCELERATION);
                    disp += v;
                }
                const px = tank.x + cx * disp;
                const py = tank.y + cy * disp;
                const latAt = Math.abs((px - t.m.x) * t.nx + (py - t.m.y) * t.ny);
                const marginT = latAt - t.danger;
                if (marginT < worst) worst = marginT;
            }
            score += Math.min(worst, 18) * 120;
            // wall room ~14 ticks out
            const fx14 = tank.x + cx * 30,
                fy14 = tank.y + cy * 30;
            const wroom = Math.min(W - Math.abs(fx14), H - Math.abs(fy14));
            if (wroom < 30) score -= (30 - wroom) * 90;
            if (wroom < 12) score -= 4000;
            // stay off the enemy hull
            if (E) {
                const ed = dist(fx14, fy14, E.x, E.y);
                if (ed < 85) score -= (85 - ed) * 60;
            }
            // slight preference for keeping current momentum & committed side
            score += v0 * 40;
            const prim = threats[0];
            const sidedir = Math.atan2(prim.ny * prim.m.side, prim.nx * prim.m.side) * DEGREES;
            score -= Math.abs(na(cand - (sidedir + prim.m.jitter))) * 1.2;
            // Ghost shot: their gun is about to go live aimed down our
            // current velocity - favor candidates that break that vector.
            if (E && E.gunHeat < 15 && myV > 1) {
                const vHead = Math.atan2(R.myVy, R.myVx) * DEGREES;
                const dev = Math.abs(na(cand - vHead));
                if (dev > 40 && dev < 130) score += 260;
            }
            // A dodge that also progresses toward a live powerup is free
            // money - the pickup war decides long matches.
            if (R.pu) {
                const puDev = Math.abs(na(cand - tank.angleTo(R.pu.x, R.pu.y)));
                if (puDev < 60 && tank.distanceTo(R.pu.x, R.pu.y) < 150) score += 650 * (1 - puDev / 60);
            }
            if (best === null || score > best.score) best = {
                score,
                cand
            };
            if (R.dodgeAngle !== undefined && R.dodgeAngle !== null && Math.abs(na(cand - R.dodgeAngle)) < 16) keepScore = score;
        }
        // Hysteresis: a committed dodge heading survives unless a clearly
        // better one appears - direction thrash means zero net displacement.
        if (keepScore !== null && keepScore > best.score - 400 && keepScore > -500) {
            moveAngle = R.dodgeAngle;
        } else {
            moveAngle = best.cand;
            R.dodgeAngle = best.cand;
        }
        // Anti-lead: while the nearest impact still has slack, wobble the
        // throttle so a linear predictor's displacement estimate is garbage.
        const prim = threats[0];
        const slack = prim.tImpact - ((Math.max(0, prim.danger + 4 - Math.abs(prim.lat))) / MAX_ACTUAL_SPEED + 5);
        if (it > (R.jigNext || 0)) {
            R.jig = 0.55 + Math.random() * 0.45;
            R.jigNext = it + 3 + Math.random() * 3;
        }
        throttle = slack > 3 ? R.jig : 1;
        moveAngle = na(moveAngle + (slack > 3 ? (R.jig - 0.775) * 24 : 0));
        R.slack = slack;
    } else {
        R.dodgeAngle = null;
        // Bunker overrides: maximum distance, absolute stillness when safe
        const near0 = R.bunker ? 230 : null;

        // ---- no missiles inbound: heat-synchronized stillness ----
        // Standing still regenerates +1/tick; moving taxes 0.25/tick. The
        // enemy gun heat is public, so we freeze precisely while their gun
        // is provably cold and start strafing a moment before it goes live.
        // A sprayer then pays shot tax + chase tax against a target that is
        // always at full lateral speed when the missile actually launches,
        // while we bank regen the rest of the time. Attrition does the rest.
        const near = near0 || (enemyFast ? 175 : 155);
        const far = R.bunker ? 900 : (enemyFast ? 285 : 265);
        // freeze is safe if their warm-up plus missile flight exceeds our
        // standing start (~11 ticks incl. detection latency)
        // Pre-emptive strafing is only worth paying for at short range,
        // where missile flight time is too short for a standing start.
        const frozenSafe = E ? (E.gunHeat / 10 + E.d / MISSILE_SPEED > 13) : true;
        const shotSoon = E && E.d < 150 && E.gunHeat < 30 && (it - R.eLastShotIt < 300 || R.enemyShots === 0);

        // serpentine wander for evasive strafing (drifts a few degrees at a time)
        if (it > (R.serpNext || 0)) {
            R.serp = (Math.random() - 0.5) * 36;
            R.serpNext = it + 4 + Math.random() * 5;
        }

        if (insurance) {
            if (E.d > 62) moveAngle = E.angle;
            else if (E.d < 45) moveAngle = na(E.angle + 180);
            else moveAngle = na(E.angle + 90 * R.strafe);
        } else if (E && eStale < 8) {
            const outBias = E.d < near ? 26 : E.d > far - 30 ? -14 : 8;
            if (E.d < 95) {
                D.bBolt++;
                moveAngle = na(E.angle + 180 + 40 * R.strafe); // bolt out
            } else if (E.d > far) {
                D.bClose++;
                moveAngle = na(E.angle + 25 * R.strafe); // close back in
            } else if (shotSoon || !frozenSafe) {
                D.bSerp++;
                // their gun is (nearly) live: full-speed serpentine strafe,
                // bowed outward so sustained pressure walks us back to range
                moveAngle = na(E.angle + (90 + outBias) * R.strafe + R.serp);
            } else if (E.d < near && E.gunHeat > 60) {
                D.bKite++;
                // kite only while their gun is warm: radial movement against
                // a live gun invites their full-power shots
                moveAngle = na(E.angle + 180 - 45 * R.strafe);
            } else if (paranoid && it % 60 < 14) {
                D.bOther++;
                moveAngle = na(E.angle + 90 * R.strafe); // jink: planes about
            } else {
                D.bFreeze++;
                moveAngle = null; // coil and regenerate
            }
        } else if (E) {
            moveAngle = na(tank.angleTo(0, 0) + 30); // drift centerward while blind
            throttle = 0.6;
        } else {
            moveAngle = null;
        }

        // Powerup runs override loitering. Contest anything we can plausibly
        // reach - every pickup the enemy banks funds their spray, and even a
        // losing race herds them onto the ambush gun. Approach with a wobble
        // so pickup-denial guns have no clean line.
        if (R.pu && !conserve) {
            const dMe = tank.distanceTo(R.pu.x, R.pu.y);
            const dEn = E ? dist(E.x, E.y, R.pu.x, R.pu.y) : 9999;
            if (dMe < dEn * 1.35 || dMe < 50) moveAngle = na(tank.angleTo(R.pu.x, R.pu.y) + R.serp * 0.6);
        }

        // Wall repulsion bends whatever heading we chose
        if (moveAngle !== null) {
            let mx = Math.cos(moveAngle * RADIANS),
                my = Math.sin(moveAngle * RADIANS);
            const wl = W - Math.abs(tank.x),
                wt = H - Math.abs(tank.y);
            if (wl < 55) mx += (tank.x > 0 ? -1 : 1) * ((55 - wl) / 22) ** 2;
            if (wt < 55) my += (tank.y > 0 ? -1 : 1) * ((55 - wt) / 22) ** 2;
            const rc = Math.hypot(tank.x, tank.y);
            if (rc > 155) {
                mx += (-tank.x / rc) * (rc - 155) / 45;
                my += (-tank.y / rc) * (rc - 155) / 45;
            }
            moveAngle = Math.atan2(my, mx) * DEGREES;
        }
    }

    // ---------------------------------------------------------------- actuation
    if (moveAngle === null) {
        tank.speed = 0;
        if (E) { // hull perpendicular to the enemy: instant dodge launch
            let diff = na(na(E.angle + 90) - tank.bodyAim);
            if (Math.abs(diff) > 90) diff = na(diff + 180);
            tank.bodyTurn = clamp(diff / MAX_BODY_TURN_DEGREES, -1, 1);
        } else tank.bodyTurn = 0;
        tank.indicator = {
            color: "#00ff88",
            intensity: 0.35
        };
    } else {
        let diff = na(moveAngle - tank.bodyAim);
        let drive = 1;
        if (Math.abs(diff) > 90) {
            diff = na(diff + 180);
            drive = -1;
        }
        tank.bodyTurn = clamp(diff / MAX_BODY_TURN_DEGREES, -1, 1);
        // S-curve sprint: flip hull curvature every ~10 ticks so predictors
        // fitting constant curvature average us to a straight line the real
        // path bows away from. Only while the clearing math has slack -
        // curvature must never fight the escape itself.
        if (threats.length > 0 && (R.slack || 0) > 4) {
            if (it > (R.sNext || 0)) {
                R.sPhase = -(R.sPhase || 1);
                R.sNext = it + 9 + Math.random() * 5;
            }
            tank.bodyTurn = clamp(tank.bodyTurn * 0.55 + (R.sPhase || 1) * 0.5, -1, 1);
        }
        tank.speed = drive * throttle;
        tank.indicator = {
            color: threats.length ? "#ff2244" : "#ffaa00",
            intensity: threats.length ? 1 : 0.5
        };
    }
    if (tank.wallCollision) { // emergency: drive off the wall
        let diff = na(tank.angleTo(0, 0) - tank.bodyAim);
        let drive = 1;
        if (Math.abs(diff) > 90) {
            diff = na(diff + 180);
            drive = -1;
        }
        tank.bodyTurn = clamp(diff / MAX_BODY_TURN_DEGREES, -1, 1);
        tank.speed = drive * 0.7;
    }

    // ---------------------------------------------------------------- gunnery
    let desiredAim = E ? E.angle : na(tank.bodyAim + tank.gunAim + 45);
    let aimDist = E ? E.d : 200;
    if (E && eStale < 4) {
        let tx = E.x,
            ty = E.y;
        for (let round = 0; round < 3; round++) {
            const flight = Math.min(60, tank.distanceTo(tx, ty) / MISSILE_SPEED + 1);
            let hx = E.x,
                hy = E.y,
                hd = R.eHeading;
            const sp = Math.min(R.eSpd, 4.9) * R.lead;
            if (sp > 0.15) {
                const steps = Math.ceil(flight);
                for (let s = 0; s < steps; s++) {
                    hd += R.eTurn * 0.5; // turn rates wash out; half-trust them
                    hx += Math.cos(hd * RADIANS) * sp;
                    hy += Math.sin(hd * RADIANS) * sp;
                    if (Math.abs(hx) > W - 7) hx = Math.sign(hx) * (W - 7);
                    if (Math.abs(hy) > H - 7) hy = Math.sign(hy) * (H - 7);
                }
            }
            tx = hx;
            ty = hy;
        }
        desiredAim = tank.angleTo(tx, ty);
        aimDist = tank.distanceTo(tx, ty);
    }

    // Powerup ambush: enemy walking to a pickup arrives at a known point at
    // a known time. Pre-aim the reception and fire so both arrive together.
    let ambush = null;
    if (R.pu && E && eStale < 3 && R.eSpd > 0.8 && R.ambushedPu !== R.pu.it) {
        const puD = dist(E.x, E.y, R.pu.x, R.pu.y);
        const headingToPu = Math.abs(na(R.eHeading - getAngle(E.x, E.y, R.pu.x, R.pu.y))) < 20;
        const theirETA = puD / Math.max(0.8, Math.min(R.eSpd, 4.9));
        const myFlight = tank.distanceTo(R.pu.x, R.pu.y) / MISSILE_SPEED;
        // only the committed final approach; one shot per powerup
        if (headingToPu && puD < 95 && puD > 25) {
            ambush = {
                eta: theirETA,
                flight: myFlight
            };
            desiredAim = tank.angleTo(R.pu.x, R.pu.y);
            aimDist = tank.distanceTo(R.pu.x, R.pu.y);
        }
    }

    const futureBody = tank.bodyAim + clamp(tank.bodyTurn, -1, 1) * MAX_BODY_TURN_DEGREES;
    const gunErrNext = na(desiredAim - (futureBody + tank.gunAim));
    tank.gunTurn = clamp(gunErrNext / MAX_GUN_TURN_DEGREES, -1, 1);

    // ---------------------------------------------------------------- fire control
    const gunNow = na(tank.bodyAim + tank.gunAim);
    const aimErr = Math.abs(na(desiredAim - gunNow));

    if (E && eStale < 3 && tank.gunHeat <= 0 && !tank.wallCollision) {
        const resolved = allMine.filter(m => m.hit || m.miss).slice(-25);
        const acc = resolved.length >= 6 ? Math.max(0.12, resolved.filter(m => m.hit).length / resolved.length) : 0.4;
        const stationary = R.eSpd < 0.4 && myV < 6; // (myV sanity: collisions garble)
        const flightCost = aimDist / MISSILE_SPEED;

        const pickEV = (p) => acc * (p * MISSILE_ENERGY_MULTIPLIER - flightCost) - p;
        const coldGun = resolved.length >= 8 && resolved.filter(m => m.hit).length / resolved.length < 0.1;
        let power = 0;
        let puSnipe = false;

        // Powerup denial: fire so missile and enemy reach the pickup together
        if (ambush && ambush.eta - ambush.flight < 4 && ambush.eta - ambush.flight > -1) {
            power = 35;
            puSnipe = true;
            R.ambushedPu = R.pu.it; // one denial shot per powerup
            D.snipes = (D.snipes || 0) + 1;
        }
        // Collect-point snap: they just picked one up and are momentarily anchored
        if (!puSnipe && R.snapAt && it < R.snapAt.until && tank.distanceTo(R.snapAt.x, R.snapAt.y) < 280) {
            power = Math.max(power, 45);
            D.snaps = (D.snaps || 0) + 1;
        }

        if (puSnipe) {
            // aim override happens below
        } else if (E.energy < 130) {
            power = Math.min(MAX_MISSILE_ENERGY, (E.energy + flightCost) / MISSILE_ENERGY_MULTIPLIER + 3);
        } else if (insurance && E.d < 75) {
            power = MAX_MISSILE_ENERGY;
        } else if (aimDist < 115) {
            power = MAX_MISSILE_ENERGY; // too close to dodge
        } else if (coldGun) {
            // Nothing lands on this opponent: stop donating energy. Rare
            // cheap probes keep the pressure and the estimate alive.
            power = it - R.lastShot > 110 ? 14 : 0;
        } else if (stationary && aimDist < 260) {
            power = MAX_MISSILE_ENERGY; // campers get the hammer
        } else {
            // cadence weapon: cheap shots that keep dodgers moving; escalate with accuracy
            power = acc > 0.4 ? 42 : acc > 0.28 ? 30 : 20;
            if (pickEV(power) < -4 && pickEV(20) < -4) {
                power = it - R.lastShot > 80 ? 16 : 0;
            }
            // punish chargers: a closing tank has committed its heading
            const closing = E.d > 1 ? -((R.eVx * (tank.x - E.x) + R.eVy * (tank.y - E.y)) / E.d) : 0;
            if (closing > 1.2 && aimDist < 230) power = Math.max(power, 45);
        }
        if (power > 0 && E.energy >= 130) {
            if (tank.energy - power < 230) power = 0; // never bankrupt ourselves
            if (tank.energy < E.energy - 120 && aimDist > 130) power = 0; // behind: only sure things
            if (R.bunker && aimDist > 110) power = 0; // wounded: hold fire
            if (resolved.length < 6 && !puSnipe && aimDist > 115 && !stationary) power = Math.min(power, 24); // gun unproven: bid small
        }
        if (conserve && !(E.energy < 130 && aimDist < 120) && !insurance) power = 0;

        const hitR = tank.size + 2 * Math.max(1, MAX_MISSILE_SIZE * (power * MISSILE_ENERGY_MULTIPLIER) / MAX_MISSILE_ENERGY);
        const tol = Math.max(1.1, Math.atan2(hitR * 0.7, aimDist) * DEGREES);

        if (power > 0 && aimErr < tol) {
            tank.fire(power);
            D.shots++;
            D.spent += power;
            R.lastShot = it;
            R.lead = 0.55 + Math.random() * 0.5; // resample so dodgers can't learn the gun
        }
    }

    // ---- dev telemetry tail ----
    R.wasFrozen = tank.speed === 0;
    if (R.wasFrozen) D.frozen++;
    else D.moving++;
    D.staleSum += Math.min(eStale, 50);
    if (eStale < 5000 && eStale > D.staleMax) D.staleMax = eStale;
    if (E) {
        D.dSum += E.d;
    }
    D.eShotsSeen = R.enemyShots;

    // ---------------------------------------------------------------- radar
    const justFired = E && E.gunHeat > R.prevHeat + 50;
    const heatSafe = E && (E.gunHeat > 140 || (justFired && E.d > 130) || E.d > 215) && E.d > 110;
    const sweepDue = it - R.lastSweep > (paranoid ? 9 : (R.pu ? 30 : 18));
    if (it >= R.sweepUntil && sweepDue && threats.length === 0 && (heatSafe || !E || eStale > 8)) {
        R.sweepUntil = it + 5;
        R.lastSweep = it;
    }

    if (it < R.sweepUntil || !E || eStale > 20) {
        tank.radarTurn = 1;
    } else {
        const wantRadar = tank.angleTo(E.x + R.eVx, E.y + R.eVy);
        const futureGunAbs = futureBody + tank.gunAim + clamp(tank.gunTurn, -1, 1) * MAX_GUN_TURN_DEGREES;
        tank.radarTurn = clamp(na(wantRadar - futureGunAbs - tank.radarAim) / MAX_RADAR_TURN_DEGREES, -1, 1);
    }
    tank.radarArc = 1;

    return tank;
}