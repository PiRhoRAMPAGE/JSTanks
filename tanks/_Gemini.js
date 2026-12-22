function main(tank, arena) {
    // =========================================================================
    // 1. INITIALIZATION & PERSISTENT STATE
    // =========================================================================
    if (!tank.retained.init) {
        tank.color = "#00f0ff";
        tank.fillColor = "#0a192f";
        tank.treadColor = "#1f4068";
        tank.gunColor = "#e43f5a";
        tank.radarColor = "#00f0ff";
        tank.victoryMessage = "Power-Up Hunter";

        tank.retained = {
            init: true,
            targetHistory: {},
            activeTargetIndex: null,
            knownPowerups: [],
            trackedMissiles: [],
            radarDir: 1,
            fullSweepActive: false,
            fullSweepAccumDeg: 0,
            lastWorldRadarAim: null,
            strafeSign: 1,
            lastStrafeFlip: 0
        };
    }

    const mem = tank.retained;
    const halfW = arena.width / 2;
    const halfH = arena.height / 2;
    const diag = Math.hypot(arena.width, arena.height);
    const maxMissileSize = TANK_SIZE / 10;

    const wrap360 = (deg) => ((deg % 360) + 360) % 360;
    const angleDiff = (targetDeg, currentDeg) => normalizeAngle(targetDeg - currentDeg);

    const computeSmoothGunTurn = (signedErrorDeg, deadbandDeg = 0.4) => {
        const absErr = Math.abs(signedErrorDeg);
        if (absErr <= deadbandDeg) return 0;

        const dampZone = 10;
        const speedScale = absErr < dampZone
            ? clamp(absErr / dampZone, 0.12, 1.0)
            : 1.0;

        const rawTurn = signedErrorDeg / Math.max(0.001, MAX_GUN_TURN_DEGREES);
        return clamp(rawTurn * speedScale, -1, 1);
    };

    const projectKinematics = (state, dtTicks, arenaHalfW, arenaHalfH) => {
        const dt = Math.max(0, dtTicks);
        const speedMag = Math.hypot(state.vx, state.vy);
        const effAx = clamp(state.ax, -0.35, 0.35);
        const effAy = clamp(state.ay, -0.35, 0.35);

        let x = state.x + state.vx * dt + 0.5 * effAx * dt * dt * 0.4;
        let y = state.y + state.vy * dt + 0.5 * effAy * dt * dt * 0.4;

        if (Math.abs(state.turnRate) > 0.12 && speedMag > 0.15) {
            const baseAngle = Math.atan2(state.vy, state.vx);
            const turnAngle = baseAngle + state.turnRate * RADIANS * dt * 0.65;
            x = state.x + Math.cos(turnAngle) * speedMag * dt;
            y = state.y + Math.sin(turnAngle) * speedMag * dt;
        }

        const margin = state.size || tank.size;
        return {
            x: clamp(x, -arenaHalfW + margin, arenaHalfW - margin),
            y: clamp(y, -arenaHalfH + margin, arenaHalfH - margin)
        };
    };

    // =========================================================================
    // 2. SENSOR FUSION & TRAJECTORY MEMORY
    // =========================================================================
    mem.trackedMissiles = mem.trackedMissiles
        .map(m => {
            const rad = m.aim * RADIANS;
            const nx = m.x + Math.cos(rad) * MISSILE_SPEED;
            const ny = m.y + Math.sin(rad) * MISSILE_SPEED;
            return {
                ...m,
                x: nx,
                y: ny,
                age: m.age + 1
            };
        })
        .filter(m =>
            m.age <= 16 &&
            Math.abs(m.x) <= halfW &&
            Math.abs(m.y) <= halfH &&
            Math.hypot(m.x - tank.x, m.y - tank.y) > tank.size * 0.4
        );

    for (const dm of tank.detectedMissiles) {
        const matchIdx = mem.trackedMissiles.findIndex(
            tm => (dm.id !== undefined && tm.id === dm.id && tm.ownerIndex === dm.ownerIndex) ||
                  Math.hypot(tm.x - dm.x, tm.y - dm.y) < MISSILE_SPEED * 2.5
        );
        const entry = {
            id: dm.id,
            ownerIndex: dm.ownerIndex,
            x: dm.x,
            y: dm.y,
            aim: dm.aim,
            energy: dm.energy,
            size: dm.size || maxMissileSize,
            age: 0,
            seenTick: tank.iteration
        };
        if (matchIdx >= 0) {
            mem.trackedMissiles[matchIdx] = entry;
        } else {
            mem.trackedMissiles.push(entry);
        }
    }

    for (const enemy of tank.detectedTanks) {
        const prev = mem.targetHistory[enemy.index];
        let vx = Math.cos(enemy.bodyAim * RADIANS) * enemy.actualSpeed;
        let vy = Math.sin(enemy.bodyAim * RADIANS) * enemy.actualSpeed;
        let ax = 0;
        let ay = 0;
        let turnRate = 0;

        if (prev && prev.lastSeen < tank.iteration) {
            const dt = Math.max(1, tank.iteration - prev.lastSeen);
            if (dt <= 4) {
                vx = (enemy.x - prev.x) / dt;
                vy = (enemy.y - prev.y) / dt;
                ax = (vx - prev.vx) / dt;
                ay = (vy - prev.vy) / dt;
                turnRate = angleDiff(enemy.bodyAim, prev.bodyAim) / dt;
            }
        }

        mem.targetHistory[enemy.index] = {
            index: enemy.index,
            x: enemy.x,
            y: enemy.y,
            vx: vx,
            vy: vy,
            ax: ax,
            ay: ay,
            bodyAim: enemy.bodyAim,
            turnRate: turnRate,
            energy: enemy.energy,
            gunHeat: enemy.gunHeat,
            size: enemy.size,
            lastSeen: tank.iteration
        };
    }

    for (const p of tank.detectedPowerups) {
        const existing = mem.knownPowerups.find(kp => Math.hypot(kp.x - p.x, kp.y - p.y) < 18);
        if (existing) {
            existing.amount = p.amount;
            existing.duration = p.duration;
            existing.lastSeen = tank.iteration;
        } else {
            mem.knownPowerups.push({
                type: p.type,
                amount: p.amount,
                x: p.x,
                y: p.y,
                duration: p.duration,
                lastSeen: tank.iteration
            });
        }
    }

    const radarReach = (tank.powerup && tank.powerup.type === "satlink")
        ? diag
        : Math.max(arena.width, arena.height) * 0.7;

    mem.knownPowerups = mem.knownPowerups.filter(kp => {
        const age = tank.iteration - kp.lastSeen;
        if ((kp.duration - age) <= 4) return false;

        const distToSelf = Math.hypot(kp.x - tank.x, kp.y - tank.y);
        const stillVisibleToSelf = tank.detectedPowerups.some(
            dp => Math.hypot(dp.x - kp.x, dp.y - kp.y) < 18
        );

        if (distToSelf < tank.size * 3.8 && !stillVisibleToSelf) return false;
        if (age > 0 && distToSelf < radarReach * 0.6 && !stillVisibleToSelf && tank.radarArc >= 0.65) {
            return false;
        }

        const claimedByEnemy = tank.detectedTanks.some(
            e => Math.hypot(e.x - kp.x, e.y - kp.y) < e.size * 2.2
        );
        if (claimedByEnemy) return false;

        return age <= 60;
    });

    let target = null;
    if (tank.detectedTanks.length > 0) {
        target = [...tank.detectedTanks].sort((a, b) => {
            const scoreA = a.distance + a.energy * 0.25;
            const scoreB = b.distance + b.energy * 0.25;
            return scoreA - scoreB;
        })[0];
        mem.activeTargetIndex = target.index;
    } else if (mem.activeTargetIndex !== null) {
        const hist = mem.targetHistory[mem.activeTargetIndex];
        if (hist && (tank.iteration - hist.lastSeen) <= 25) {
            const elapsed = tank.iteration - hist.lastSeen;
            const estNow = projectKinematics(hist, elapsed, halfW, halfH);
            target = {
                index: hist.index,
                x: estNow.x,
                y: estNow.y,
                bodyAim: hist.bodyAim,
                actualSpeed: Math.hypot(hist.vx, hist.vy),
                energy: hist.energy,
                gunHeat: hist.gunHeat,
                size: hist.size || tank.size,
                distance: Math.hypot(estNow.x - tank.x, estNow.y - tank.y),
                isEstimated: true
            };
        } else {
            mem.activeTargetIndex = null;
        }
    }

    let oppPos = null;
    if (target) {
        oppPos = { x: target.x, y: target.y };
    } else {
        const recentEntries = Object.values(mem.targetHistory)
            .filter(h => tank.iteration - h.lastSeen <= 25)
            .sort((a, b) => a.lastSeen - b.lastSeen);
        if (recentEntries.length > 0) {
            const h = recentEntries[recentEntries.length - 1];
            oppPos = projectKinematics(h, tank.iteration - h.lastSeen, halfW, halfH);
        }
    }

    // =========================================================================
    // 3. RADAR CONTROL (FULL ROTATION EVERY 45 ITERS; LOCK ON TARGET OTHERWISE)
    // =========================================================================
    const worldGunAim = wrap360(tank.bodyAim + tank.gunAim);
    const worldRadarAim = wrap360(worldGunAim + tank.radarAim);

    if (mem.lastWorldRadarAim !== null && mem.fullSweepActive) {
        const deltaDeg = angleDiff(worldRadarAim, mem.lastWorldRadarAim);
        mem.fullSweepAccumDeg += Math.abs(deltaDeg);
        if (mem.fullSweepAccumDeg >= 360) {
            mem.fullSweepActive = false;
            mem.fullSweepAccumDeg = 0;
        }
    }
    mem.lastWorldRadarAim = worldRadarAim;

    if (tank.iteration > 0 && tank.iteration % 45 === 0) {
        mem.fullSweepActive = true;
        mem.fullSweepAccumDeg = 0;
    }

    tank.radarArc = 1.0;

    if (tank.powerup && tank.powerup.type === "satlink") {
        mem.fullSweepActive = false;
        mem.fullSweepAccumDeg = 0;
        tank.radarTurn = 0;
    } else if (mem.fullSweepActive) {
        tank.radarTurn = mem.radarDir;
    } else if (target) {
        const angleToTarget = tank.angleTo(target.x, target.y);
        const radarError = angleDiff(angleToTarget, worldRadarAim);
        tank.radarTurn = Math.abs(radarError) <= 1.0
            ? 0
            : clamp(radarError / Math.max(0.001, MAX_RADAR_TURN_DEGREES), -1, 1);
    } else {
        tank.radarTurn = 0;
    }

    // =========================================================================
    // 4. THREAT EVASION & AGGRESSIVE POWER-UP PURSUIT
    // =========================================================================
    let forceX = 0;
    let forceY = 0;
    let mustMove = false;
    let evasionActive = false;
    let taskUrgency = 0;
    let statusMsg = "Holding (Regen)";
    let closestInboundMissile = null;
    let nearMissThreat = false;

    // --- A. MISSILE EVASION ---
    const missileThreatRadius = tank.size * 3.8 + maxMissileSize * 2.5;
    for (const m of mem.trackedMissiles) {
        const mRad = m.aim * RADIANS;
        const mVx = Math.cos(mRad) * MISSILE_SPEED;
        const mVy = Math.sin(mRad) * MISSILE_SPEED;

        const rx = tank.x - m.x;
        const ry = tank.y - m.y;
        const vDotV = mVx * mVx + mVy * mVy;
        const tCPA = (rx * mVx + ry * mVy) / vDotV;

        if (tCPA < -2 || tCPA > 110) continue;

        const clampedT = Math.max(0, tCPA);
        const cpaX = m.x + mVx * clampedT;
        const cpaY = m.y + mVy * clampedT;
        const distCPA = Math.hypot(tank.x - cpaX, tank.y - cpaY);

        if (distCPA < missileThreatRadius * 1.25 && clampedT < 55) {
            nearMissThreat = true;
        }

        if (distCPA < missileThreatRadius * 1.35 && (!closestInboundMissile || clampedT < closestInboundMissile.tCPA)) {
            closestInboundMissile = { m, cpaX, cpaY, distCPA, tCPA: clampedT };
        }

        if (distCPA < missileThreatRadius && tank.energy > 4) {
            mustMove = true;
            evasionActive = true;

            const timeUrgency = clamp(1 - clampedT / 110, 0.25, 1.0);
            const closenessUrgency = clamp(1 - distCPA / missileThreatRadius, 0.25, 1.0);
            const mUrgency = clamp(0.65 + 0.35 * Math.max(timeUrgency, closenessUrgency * 0.85 + timeUrgency * 0.35), 0.65, 1.0);
            taskUrgency = Math.max(taskUrgency, mUrgency);

            const perp1X = -Math.sin(mRad);
            const perp1Y = Math.cos(mRad);
            const perp2X = Math.sin(mRad);
            const perp2Y = -Math.cos(mRad);

            const side1 = rx * perp1X + ry * perp1Y;
            const side2 = rx * perp2X + ry * perp2Y;

            const test1X = tank.x + perp1X * 70;
            const test1Y = tank.y + perp1Y * 70;
            const test2X = tank.x + perp2X * 70;
            const test2Y = tank.y + perp2Y * 70;

            const safe1 = arena.contains(test1X, test1Y, tank.size * 2.2) ? 1.0 : 0.1;
            const safe2 = arena.contains(test2X, test2Y, tank.size * 2.2) ? 1.0 : 0.1;

            const score1 = (side1 >= 0 ? 1.3 : 0.85) * safe1;
            const score2 = (side2 >= 0 ? 1.3 : 0.85) * safe2;

            const dodgeForce = 6.5 + 5.5 * mUrgency;
            if (score1 >= score2) {
                forceX += perp1X * dodgeForce;
                forceY += perp1Y * dodgeForce;
            } else {
                forceX += perp2X * dodgeForce;
                forceY += perp2Y * dodgeForce;
            }
            statusMsg = `Evade (${Math.round(mUrgency * 100)}%)`;
        }
    }

    // --- B. TANK COLLISION EVASION ---
    const closeOpponentDist = tank.size * 7.5;
    let hasCloseOpponent = false;
    for (const enemy of tank.detectedTanks) {
        if (enemy.distance < closeOpponentDist) {
            hasCloseOpponent = true;
        }
        const collisionThreshold = (tank.size + enemy.size) * 2.85;
        if (enemy.distance < collisionThreshold && tank.energy > 8) {
            mustMove = true;
            evasionActive = true;
            const tUrgency = clamp((collisionThreshold - enemy.distance) / (tank.size * 3.5), 0.4, 1.0);
            taskUrgency = Math.max(taskUrgency, tUrgency);

            const awayAngle = Math.atan2(tank.y - enemy.y, tank.x - enemy.x);
            const strength = 3.0 + 5.5 * tUrgency;
            forceX += Math.cos(awayAngle) * strength;
            forceY += Math.sin(awayAngle) * strength;
            statusMsg = `Tank Dodge (${Math.round(tUrgency * 100)}%)`;
        }
    }

    // --- C. WALL COLLISION EVASION ---
    const wallBuffer = Math.max(tank.size * 3.2, Math.abs(tank.actualSpeed) * 15 + tank.size * 2.0);
    const dLeft = tank.x - (-halfW);
    const dRight = halfW - tank.x;
    const dTop = tank.y - (-halfH);
    const dBottom = halfH - tank.y;

    const checkWall = (dist, nx, ny) => {
        if (dist < wallBuffer && tank.energy > 6) {
            const wUrgency = clamp(Math.pow((wallBuffer - dist) / wallBuffer, 1.35), 0.35, 1.0);
            mustMove = true;
            evasionActive = true;
            taskUrgency = Math.max(taskUrgency, wUrgency);
            const strength = 3.0 + 5.5 * wUrgency;
            forceX += nx * strength;
            forceY += ny * strength;
            statusMsg = `Wall Dodge (${Math.round(wUrgency * 100)}%)`;
        }
    };
    checkWall(dLeft, 1, 0);
    checkWall(dRight, -1, 0);
    checkWall(dTop, 0, 1);
    checkWall(dBottom, 0, -1);

    // --- D. AGGRESSIVE POWER-UP SEEKING (DIRECT WHEN CLEAR, PERPENDICULAR-BIASED UNDER PROXIMITY) ---
    const coastIsClear = !evasionActive && !nearMissThreat && !hasCloseOpponent;

    let targetPowerup = null;
    if (!evasionActive && mem.knownPowerups.length > 0 && tank.energy > 12) {
        let bestScore = -Infinity;
        for (const p of mem.knownPowerups) {
            const dist = Math.hypot(p.x - tank.x, p.y - tank.y);
            const remDuration = Math.max(1, p.duration - (tank.iteration - p.lastSeen));
            const estMoveCost = (dist / MAX_ACTUAL_SPEED) * MOVEMENT_COST_MULTIPLIER * 0.45;

            let value = 70;
            if (p.type === "repair") value = p.amount * (tank.energy < 800 ? 4.4 : 2.8);
            else if (p.type === "energy") value = p.amount * (tank.energy < 750 ? 3.8 : 2.4);
            else if (p.type === "firepower" || p.type === "smart missiles") value = p.amount * 2.4;
            else if (p.type === "airstrike") value = 150;
            else if (p.type === "armor") value = p.amount * 2.4;
            else if (p.type === "speed" || p.type === "guncool" || p.type === "satlink") value = p.amount * 1.8;

            let contestBonus = 0;
            if (oppPos) {
                const oppDistToP = Math.hypot(p.x - oppPos.x, p.y - oppPos.y);
                if (dist <= oppDistToP * 1.1) {
                    contestBonus = 20;
                } else if (oppDistToP < dist * 0.75) {
                    contestBonus = -25;
                }
            }

            const highValueBonus = value >= 80 ? 45 : 15;
            const netScore = value + highValueBonus + contestBonus - estMoveCost - dist * 0.015;

            if (netScore >= 20 && netScore > bestScore) {
                bestScore = netScore;
                targetPowerup = { ...p, dist, remDuration, value };
            }
        }
    }

    if (targetPowerup) {
        const dx = targetPowerup.x - tank.x;
        const dy = targetPowerup.y - tank.y;
        const dist = Math.max(1, targetPowerup.dist);
        const dirToPwrX = dx / dist;
        const dirToPwrY = dy / dist;

        let moveDirX = dirToPwrX;
        let moveDirY = dirToPwrY;

        if (!coastIsClear && oppPos) {
            const odx = oppPos.x - tank.x;
            const ody = oppPos.y - tank.y;
            const oDist = Math.max(1, Math.hypot(odx, ody));
            const oppAxisX = odx / oDist;
            const oppAxisY = ody / oDist;
            const perpOpp1X = -oppAxisY;
            const perpOpp1Y = oppAxisX;
            const perpOpp2X = oppAxisY;
            const perpOpp2Y = -oppAxisX;

            if (tank.iteration - mem.lastStrafeFlip > 20 + (tank.iteration % 10)) {
                mem.strafeSign *= -1;
                mem.lastStrafeFlip = tank.iteration;
            }

            const nearPickupScale = clamp((dist - tank.size * 2.5) / (tank.size * 5.0), 0.1, 0.75);
            let bestDirScore = -Infinity;

            for (let i = -8; i <= 8; i++) {
                const offsetRad = (i * 7) * RADIANS;
                const cosA = Math.cos(offsetRad);
                const sinA = Math.sin(offsetRad);
                let cx = dirToPwrX * cosA - dirToPwrY * sinA;
                let cy = dirToPwrX * sinA + dirToPwrY * cosA;
                const cLen = Math.hypot(cx, cy) || 1;
                cx /= cLen;
                cy /= cLen;

                if (!arena.contains(tank.x + cx * 35, tank.y + cy * 35, tank.size * 1.8)) {
                    continue;
                }

                const pwrProgress = cx * dirToPwrX + cy * dirToPwrY;
                const perpSpeed = Math.max(
                    Math.abs(cx * perpOpp1X + cy * perpOpp1Y),
                    Math.abs(cx * perpOpp2X + cy * perpOpp2Y)
                );
                const oppAxisSpeed = Math.abs(cx * oppAxisX + cy * oppAxisY);
                const tieBias = ((cx * perpOpp1X + cy * perpOpp1Y) * mem.strafeSign >= 0 ? 0.04 : 0);

                const dirScore =
                    pwrProgress * 1.6 +
                    perpSpeed * (0.85 * nearPickupScale) -
                    oppAxisSpeed * (0.75 * nearPickupScale) +
                    tieBias;

                if (dirScore > bestDirScore) {
                    bestDirScore = dirScore;
                    moveDirX = cx;
                    moveDirY = cy;
                }
            }
        }

        const moveAngle = Math.atan2(moveDirY, moveDirX);
        const travelTicks = targetPowerup.dist / Math.max(1, MAX_ACTUAL_SPEED);
        const timePressure = clamp(1 - targetPowerup.remDuration / Math.max(20, travelTicks * 1.8), 0.35, 1.0);
        const highValueUrgency = clamp(targetPowerup.value / 110, 0.4, 1.0);

        const pUrgency = clamp(0.8 + 0.15 * timePressure + 0.1 * highValueUrgency, 0.8, 1.0);
        mustMove = true;
        taskUrgency = Math.max(taskUrgency, pUrgency);

        const pull = coastIsClear ? 8.0 : (4.5 + 3.5 * pUrgency);
        forceX += Math.cos(moveAngle) * pull;
        forceY += Math.sin(moveAngle) * pull;
        statusMsg = coastIsClear
            ? `Direct ${targetPowerup.type}`
            : `Rush ${targetPowerup.type} (${Math.round(pUrgency * 100)}%)`;
    }

    // --- E. URGENCY-SCALED SPEED & TURN ACTUATION ---
    if (mustMove && Math.hypot(forceX, forceY) > 0.05) {
        const desiredHeading = Math.atan2(forceY, forceX) * DEGREES;
        const forwardErr = angleDiff(desiredHeading, tank.bodyAim);
        const reverseHeading = wrap360(desiredHeading + 180);
        const reverseErr = angleDiff(reverseHeading, tank.bodyAim);

        let moveDir = 1;
        let turnErr = forwardErr;
        if (Math.abs(reverseErr) < Math.abs(forwardErr) - 8) {
            moveDir = -1;
            turnErr = reverseErr;
        }

        tank.bodyTurn = clamp(turnErr / MAX_BODY_TURN_DEGREES, -1, 1);

        const urgencySpeed = coastIsClear ? 1.0 : lerp(0.65, 1.0, clamp(taskUrgency, 0, 1));
        const alignFactor = evasionActive
            ? Math.max(0.65, Math.cos(turnErr * RADIANS))
            : Math.max(0.55, Math.cos(turnErr * RADIANS));

        tank.speed = moveDir * clamp(urgencySpeed * alignFactor, 0.55, 1.0);
    } else {
        tank.speed = 0;
        tank.bodyTurn = 0;
    }

    // =========================================================================
    // 5. PREDICTIVE GUN LOCK (EVEN WHEN OUT OF RADAR SIGHT) & FIREPOWER
    // =========================================================================
    const expectedBodyDelta = tank.bodyTurn * MAX_BODY_TURN_DEGREES;
    const projectedGunWorld = wrap360(worldGunAim + expectedBodyDelta);
    const bodyCounterTurn = -expectedBodyDelta / Math.max(0.001, MAX_GUN_TURN_DEGREES);

    let intercepted = false;
    if (
        closestInboundMissile &&
        closestInboundMissile.distCPA < tank.size * 2.4 &&
        closestInboundMissile.tCPA < 24 &&
        tank.gunHeat === 0 &&
        tank.energy > 45
    ) {
        const mAngle = tank.angleTo(closestInboundMissile.m.x, closestInboundMissile.m.y);
        const mGunErr = angleDiff(mAngle, projectedGunWorld);
        if (Math.abs(mGunErr) <= 3.0) {
            tank.gunTurn = clamp(computeSmoothGunTurn(mGunErr, 0.35) + bodyCounterTurn * 0.5, -1, 1);
            tank.fire(clamp(6, 5, Math.min(MAX_MISSILE_ENERGY, tank.energy - 35)));
            intercepted = true;
        }
    }

    if (!intercepted && target) {
        const hist = mem.targetHistory[target.index];
        const elapsedSinceSeen = hist ? Math.max(0, tank.iteration - hist.lastSeen) : 0;
        const freshTracking = elapsedSinceSeen <= 4;
        const vx = hist ? hist.vx : Math.cos(target.bodyAim * RADIANS) * target.actualSpeed;
        const vy = hist ? hist.vy : Math.sin(target.bodyAim * RADIANS) * target.actualSpeed;
        const ax = hist ? hist.ax : 0;
        const ay = hist ? hist.ay : 0;
        const turnRate = hist ? hist.turnRate : 0;

        const baseState = hist
            ? { x: hist.x, y: hist.y, vx, vy, ax, ay, turnRate, size: target.size }
            : { x: target.x, y: target.y, vx, vy, ax: 0, ay: 0, turnRate: 0, size: target.size };

        let predX = target.x;
        let predY = target.y;
        let tFlight = target.distance / MISSILE_SPEED;

        for (let iter = 0; iter < 8; iter++) {
            const totalHorizon = Math.min(115, Math.max(0, elapsedSinceSeen + tFlight));
            const estPos = projectKinematics(baseState, totalHorizon, halfW, halfH);
            predX = estPos.x;
            predY = estPos.y;
            tFlight = Math.hypot(predX - tank.x, predY - tank.y) / MISSILE_SPEED;
        }

        const predDist = Math.hypot(predX - tank.x, predY - tank.y);
        const aimAngle = tank.angleTo(predX, predY);

        const signedGunError = angleDiff(aimAngle, projectedGunWorld);
        const absGunError = Math.abs(signedGunError);
        tank.gunTurn = clamp(computeSmoothGunTurn(signedGunError, 0.4) + bodyCounterTurn * 0.5, -1, 1);

        const effectiveHitRadius = target.size + maxMissileSize * 1.5;
        const targetHalfAngleDeg = Math.atan2(effectiveHitRadius, Math.max(20, predDist)) * DEGREES;

        const aimAccuracyScore = clamp(1 - absGunError / Math.max(1.0, targetHalfAngleDeg), 0, 1);
        const distanceScore = clamp(1 - (predDist / (diag * 0.85)) * 0.75, 0.2, 1.0);
        const speedMag = Math.hypot(vx, vy);
        const kinematicsScore = clamp(
            1 - (speedMag / Math.max(1, MAX_ACTUAL_SPEED)) * 0.25 - Math.abs(turnRate) * 0.03,
            0.35,
            1.0
        );
        const stalenessPenalty = clamp(1 - elapsedSinceSeen * 0.025, 0.5, 1.0);
        const nearWall = arena.nearestWallDistance(predX, predY) < target.size * 2.2;
        const wallBonus = nearWall ? 1.15 : 1.0;

        const hitProbability = clamp(
            Math.pow(aimAccuracyScore, 1.3) * (0.5 * distanceScore + 0.5 * kinematicsScore) * stalenessPenalty * wallBonus,
            0,
            1
        );

        const aimGate = Math.max(1.2, targetHalfAngleDeg * 0.68);
        const lowEnergyConserve = tank.energy < 110;
        const minReserve = lowEnergyConserve ? 65 : (tank.energy < 220 ? 50 : (evasionActive ? 40 : 28));
        const minProbGate = lowEnergyConserve ? 0.65 : (tank.energy < 180 ? 0.48 : 0.38);

        if (
            tank.gunHeat === 0 &&
            freshTracking &&
            tank.energy > minReserve &&
            absGunError <= aimGate &&
            hitProbability >= minProbGate
        ) {
            const scaledProb = clamp((hitProbability - minProbGate) / (1 - minProbGate), 0, 1);
            let shotEnergy = lerp(6, MAX_MISSILE_ENERGY, Math.pow(scaledProb, 1.25));

            const dmgMultiplier = MISSILE_ENERGY_MULTIPLIER * (tank.powerup && tank.powerup.type === "firepower" ? 2 : 1);
            const neededForKill = Math.ceil((target.energy + 10) / dmgMultiplier);
            shotEnergy = Math.min(shotEnergy, neededForKill);

            shotEnergy = clamp(shotEnergy, 5, Math.min(MAX_MISSILE_ENERGY, tank.energy - minReserve));

            if (shotEnergy >= 5) {
                tank.fire(shotEnergy);
            }
        }
    } else if (!intercepted) {
        tank.gunTurn = clamp(0.2 * mem.radarDir + bodyCounterTurn * 0.5, -1, 1);
    }

    // =========================================================================
    // 6. TELEMETRY & INDICATOR FEEDBACK
    // =========================================================================
    tank.message = statusMsg;
    tank.indicator = {
        color: evasionActive ? "#ff0044" : (tank.speed === 0 ? "#00ff88" : "#00f0ff"),
        intensity: clamp(tank.energy / MAX_TANK_ENERGY, 0.15, 1)
    };

    return tank;
}