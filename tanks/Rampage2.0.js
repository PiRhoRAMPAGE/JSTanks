

function main(tank, arena) {
    // --- 1. INITIALIZATION ---
    // 1.1 Initialize variables and constants
    const memory = tank.retained;
    let messageOverride = false;
    let firedThisTick = false;
    let forceX = 0, forceY = 0;
    
    const weights = {
        walls: 20000,
        missiles: 10000,
        powerups: 5000,
        targets: 1000,
    };

    const powerupWeights = {
        "speed": 1,
        "energy": 1,
        "repair": 1,
        "smart missiles": 1,
        "armor": 0.9,
        "airstrike": 0.8,
        "firepower": 0.7,
        "guncool": 0.6,
        "satlink": 0.1,
    };

    let target = null;
    let bestTargetPriority = -Infinity;
    const distanceFactorBase = 1 / MAX_DISTANCE;
    const energyFactorBase = 1 / MAX_TANK_ENERGY;
    for (let i = 0; i < tank.detectedTanks.length; i++) {
        const t = tank.detectedTanks[i];
        const priority = (1 - t.distance * distanceFactorBase) * (1 - t.energy * energyFactorBase);
        if (priority > bestTargetPriority) {
            bestTargetPriority = priority;
            target = { ...t, priority };
        }
    }

    // 1.2 Initialize memory
    if (tank.iteration === 0) {
        memory.target = target;
        memory.powerupsSeen = 0;
        memory.powerupsCollected = 0;
        memory.powerupsCollectedByTarget = 0;
        memory.powerups = [];
        memory.targetHistory = [];
        memory.lastForceMagnitude = 0;
        memory.avgForceMagnitude = 0;
        memory.wallSafetyBuffer = MAX_ACTUAL_SPEED * 10;
    }

    // --- 2. HELPER UTILITIES ---
    // 2.1 Applies forces to force vectors
    const applyForce = (directionRad, magnitude) => {
        forceX += Math.cos(directionRad) * magnitude;
        forceY += Math.sin(directionRad) * magnitude;
    };
    // 2.2 Calculates perpendicular component of target trajectory
    const getPerpendicularComponent = (t) => {
        const angleDifference = normalizeAngle(t.angleTo - t.bodyAim);
        return Math.sin(angleDifference * RADIANS);
    };
    // 2.3 Predicts the future position of a tank or missile
    const predictPosition = (t, iterations) => {
        let predicted = { ...t };
        const hasBodyAim = typeof t.bodyAim === "number";
        const initialTrajectory = hasBodyAim ? t.bodyAim : t.aim;
        const history = tank.retained.targetHistory;
        const recentStates = history.slice(-7);
        const transitionCount = Math.max(0, recentStates.length - 1);
        const weightSum = (transitionCount * (transitionCount + 1)) / 2;
        let avgRotationRate = 0;
        let avgSpeed = 0;
        let isContinuous = true;
        recentStates.slice(1).forEach((state, i) => {
            const weight = i + 1;
            const prev = recentStates[i];            
            if (!isContinuous || prev.iteration !== state.iteration - 1) {
                isContinuous = false;
                return;
            }
            const stateAim = (typeof state.bodyAim === "number") ? state.bodyAim : state.aim;
            const prevAim = (typeof prev.bodyAim === "number") ? prev.bodyAim : prev.aim;            
            avgRotationRate += normalizeAngle(stateAim - prevAim) * weight;
            avgSpeed += state.actualSpeed * weight;
        });
        if (isContinuous && weightSum > 0) {
            avgRotationRate /= weightSum;
            avgSpeed /= weightSum;
        }
        let currentRotation = initialTrajectory * RADIANS;
        const stepRotation = avgRotationRate * RADIANS;
        for (let i = 0; i < iterations; i++) {
            let vx = Math.cos(currentRotation) * avgSpeed;
            let vy = Math.sin(currentRotation) * avgSpeed;            
            const nextX = predicted.x + vx;
            const nextY = predicted.y + vy;
            if (hasBodyAim) {
                vx = (nextX - tank.size < MIN_X || nextX + tank.size > MAX_X) ? 0 : vx;
                vy = (nextY - tank.size < MIN_Y || nextY + tank.size > MAX_Y) ? 0 : vy;
            }
            predicted.x += vx;
            predicted.y += vy;
            currentRotation += stepRotation;
        }
        predicted.angleTo = tank.angleTo(predicted.x, predicted.y);
        predicted.distance = tank.distanceTo(predicted.x, predicted.y);
        const normalizedAvgSpeed = MAX_ACTUAL_SPEED ? (Math.abs(avgSpeed) / MAX_ACTUAL_SPEED) : 0;
        predicted.energy -= normalizedAvgSpeed * iterations * MOVEMENT_COST_MULTIPLIER;
        return predicted;
    };
    // 2.4 Caclulates recent accuracy over specified number of frames
    const getRecentAccuracy = (frames) => {
        const allMissiles = Object.values(tank.missiles);
        const recentMissiles = allMissiles.filter(m => (tank.iteration - m.iterationFired) <= frames);
        const completedShots = recentMissiles.filter(m => m.hit || m.miss);
        if (completedShots.length === 0) return 0.5;
        const hits = completedShots.filter(m => m.hit).length;
        return hits / completedShots.length;
    };

    // --- 3. AESTHETICS ---
    // 3.1 Default colors
    tank.color = "#FF0000";
    tank.fillColor = "#000000";
    tank.indicator.color = "#00ff00";
    tank.indicator.intensity = (tank.iteration >> 2) & 1;
    // 3.2 Backup version colors
    if (tank.name.indexOf(".bak") > -1) { 
        tank.color = "#00FF00";
        tank.fillColor = "#000000";
        tank.indicator.color = "#ff0000";
        tank.indicator.intensity = (tank.iteration >> 2) & 1;
    }

    // --- 4. COLLECT MISSILE DATA ---
    const incomingMissiles = tank.detectedMissiles.filter(m => {
        const safetyBuffer = tank.size * 2.5;
        const dx = m.x - tank.x;
        const dy = m.y - tank.y;
        const mvx = Math.cos(m.aim * RADIANS) * MISSILE_SPEED;
        const mvy = Math.sin(m.aim * RADIANS) * MISSILE_SPEED;
        const dotProduct = dotProduct2D(mvx, mvy, dx, dy);
        if (dotProduct >= 0) return false; // Missile moving away
        const timeToCpa = -dotProduct / (MISSILE_SPEED * MISSILE_SPEED);
        const cpaX = m.x + mvx * timeToCpa;
        const cpaY = m.y + mvy * timeToCpa;
        const distAtCpa = tank.distanceTo(cpaX, cpaY);
        m.priority = (
            0.50 * (1 - (m.distance / MAX_DISTANCE) ** 2) +
            0.35 * (1 - (distAtCpa / safetyBuffer) ** 2) +
            0.15 * (m.energy / MAX_MISSILE_ENERGY) 
        );
        return distAtCpa < safetyBuffer;
    }).toSorted((a, b) => b.priority - a.priority);

    // --- 5. COLLECT POWERUP DATA ---
    // 5.1 Update known powerups
    memory.powerups = memory.powerups.filter(p => {
        p.duration--;
        p.distance = tank.distanceTo(p.x, p.y);
        let isCollected = tank.powerupCollected || p.distance < tank.size * 2;
        if (isCollected) memory.powerupsCollected++;
        if (!isCollected && tank.detectedTanks.length > 0) {
            isCollected = tank.detectedTanks.some(enemy => {
                const distToEnemy = getDistance(enemy.x, enemy.y, p.x, p.y);
                if (distToEnemy <= enemy.size * 2) {
                    memory.powerupsCollectedByTarget++;
                    return true;
                }
                return false;
            });
        }
        const isExpired = p.duration <= 0;
        return !isCollected && !isExpired;
    });

    // 5.2 Scan for new powerups and threats
    const powerupsCollectedByMe = memory.powerupsCollected;
    const powerupsCollectedTotal = memory.powerupsCollected + memory.powerupsCollectedByTarget;
    const powerupFitness = powerupsCollectedByMe / powerupsCollectedTotal || 0.5;
    const scanInterval = Math.floor(45 + 10 * powerupFitness);
    if (tank.iteration % scanInterval === 0 || tank.radarAim !== 0) {
        tank.radarTurn = Math.sign(tank.radarAim) || 1; 
    }

    // 5.3 Remember any newly detected powerups
    tank.detectedPowerups.forEach(newP => {
        const exists = memory.powerups.find(p => p.x === newP.x && p.y === newP.y);
        if (!exists) {
            memory.powerupsSeen++;
            memory.powerups.push(newP)
        }
        else exists.duration = newP.duration;
    });
    for (let i = 0; i < memory.powerups.length; i++) {
        const p = memory.powerups[i];
        const travelTime = p.distance / MAX_ACTUAL_SPEED;
        const reach = clamp((p.duration - travelTime) / p.duration, 0, 1);
        const distWeight = 1 - p.distance / MAX_DISTANCE;
        const amount = p.amount / MAX_POWERUP_AMOUNT;
        p.priority = distWeight * distWeight * amount * reach;
    }
    memory.powerups.sort((a, b) => b.priority - a.priority);

    // --- 6. TARGET ENGAGEMENT ---
    const recentAccuracy = getRecentAccuracy(50);
    let vulnerableTargets = 0;
    if (target) {
        const targetPerpComponent = getPerpendicularComponent(target);
        // 6.1 Calculate target vulnerability
        const cornerThreshold = MAX_DISTANCE / 6;
        const targetCornerDist = Math.min(
            getDistance(target.x, target.y, MIN_X, MIN_Y),
            getDistance(target.x, target.y, MIN_X, MAX_Y),
            getDistance(target.x, target.y, MAX_X, MIN_Y),
            getDistance(target.x, target.y, MAX_X, MAX_Y),
        );
        const cornerFactor = Math.min(targetCornerDist, cornerThreshold) / cornerThreshold;
        const targetWallDist = arena.nearestWallDistance(target.x, target.y);
        let targetWallAngle = arena.nearestWallAngle(target.x, target.y);
        const relativeWallAngle = normalizeAngle(target.bodyAim - targetWallAngle);
        const wallAngleFactor = Math.abs(Math.sin(relativeWallAngle * RADIANS));
        const wallThreshold = MAX_DISTANCE / 10;
        const wallFactor = (Math.min(targetWallDist, wallThreshold) / wallThreshold);
        target.energyRatio = target.energy / (tank.energy + target.energy);
        target.vulnerability = (
            // Spatial factors - 45%
            0.25 * (1 - cornerFactor ** 2) +
            0.20 * (1 - wallFactor * Math.min(0.1, wallAngleFactor)) +
            // Target status factors - 35%
            0.35 * (1 - target.energyRatio) +
            // Probability of hit factors - 20%
            0.08 * (1 - Math.abs(targetPerpComponent)) +
            0.07 * (1 - target.distance / MAX_DISTANCE) +
            0.03 * (recentAccuracy) +
            0.02 * (1 - Math.abs(target.speed)) 
        ) ** 2;
        // consider your power ups
        if (tank.powerup.amount && tank.powerup.type ) {
            const energyMultiplier = 1 - target.energyRatio;
            const powerupRemaining = tank.powerup.amount / MAX_POWERUP_AMOUNT;
            const powerupAdvantage = (tank.powerup.type === "airstrike") ? 0.1 : powerupWeights[tank.powerup.type];
            const powerupBonus = energyMultiplier * powerupRemaining * powerupAdvantage;
            target.vulnerability = Math.min(1, target.vulnerability + powerupBonus);
        }
        
        if (target.vulnerability > target.energyRatio) {
            vulnerableTargets++;
            messageOverride = `${target.name} vulnerable`;
        }
        // 6.2 Predictive aiming 
        let eventRecord = { ...target };
        let predicted = { ...target };
        let missileTime = target.distance / MISSILE_SPEED;
        let gunWorldAngle = tank.bodyAim + tank.gunAim;
        let turretTurnTime = Math.abs(normalizeAngle(target.angleTo - gunWorldAngle)) / MAX_GUN_TURN_DEGREES;
        /*
         This loop is outside of the predictPosition function, because I wanted to account for the
         time it takes to rotate your turret to the position of the target, but I wanted to do so
         independently of the predictPosition function. This is because the function may be used to
         predict the positon of an object at a given future iteration, and that shouldnt always be
         contingent on the guns rotations (if im not aiming at the object).
         */ 
        for (let i = 0; i < missileTime; i++) {
            const lastX = predicted.x;
            const lastY = predicted.y;
            const prediction = predictPosition(target, missileTime + turretTurnTime);
            predicted.x = lastX + (prediction.x - lastX) / 2;
            predicted.y = lastY + (prediction.y - lastY) / 2;
            predicted.angleTo = tank.angleTo(predicted.x, predicted.y);
            predicted.distance = tank.distanceTo(predicted.x, predicted.y);
            predicted.energy = prediction.energy;
            missileTime = predicted.distance / MISSILE_SPEED;
            turretTurnTime = Math.abs(normalizeAngle(predicted.angleTo - gunWorldAngle)) / MAX_GUN_TURN_DEGREES;
            if (getDistance(lastX, lastY, predicted.x, predicted.y) < MAX_ACTUAL_SPEED / 2) {
                break;
            }
        }
   
        // Update event record 
        eventRecord.predicted = { ...predicted };

        // 6.3 Wall-pinning logic 
        const normalizedTargetDistance = predicted.distance / MAX_DISTANCE;
        const aimOffset = (0.75 - normalizedTargetDistance / 2) * (normalizedTargetDistance ** 2);
        const finalAngleToTarget = tank.angleTo(predicted.x, predicted.y);
        targetWallAngle = arena.nearestWallAngle(predicted.x, predicted.y);
        let targetAngleToRef = normalizeAngle(targetWallAngle - finalAngleToTarget);
        let targetDistToRef = arena.nearestWallDistance(predicted.x, predicted.y);
        let targetDistToRefNorm = targetDistToRef / (ARENA_WIDTH / 2);
        let intent = `Engaging ${target.name}`;

        // 6.4 Powerup denial & imminent pickup destruction logic
        memory.targetPowerupAngle = 0;
        memory.targetPowerupDistance = MAX_DISTANCE;
        memory.targetSeekingPowerup = false;
        let imminentPowerupToDestroy = null;

        if (memory.powerups.length > 0) { 
            const closestPowerupToTarget = memory.powerups.reduce((prev, curr) => {
                const distToPrev = getDistance(predicted.x, predicted.y, prev.x, prev.y);
                const distToCurr = getDistance(predicted.x, predicted.y, curr.x, curr.y);
                return (distToCurr < distToPrev) ? curr : prev;
            });
            const distFromPredicted = getDistance(predicted.x, predicted.y, closestPowerupToTarget.x, closestPowerupToTarget.y);
            const distFromActualTarget = getDistance(target.x, target.y, closestPowerupToTarget.x, closestPowerupToTarget.y);
            memory.targetPowerupDistance = Math.min(distFromPredicted, distFromActualTarget);
            memory.targetPowerupAngle = normalizeAngle(getAngle(closestPowerupToTarget.x, closestPowerupToTarget.y, target.x, target.y));
            const relAngle = normalizeAngle(memory.targetPowerupAngle - normalizeAngle(predicted.bodyAim * Math.sign(predicted.speed)));
            memory.targetSeekingPowerup = (
                Math.abs(relAngle) < 5 ||
                Math.abs(relAngle) < 15 && memory.targetPowerupDistance < ARENA_WIDTH ||
                Math.abs(relAngle) < 45 && memory.targetPowerupDistance < ARENA_WIDTH / 2 ||
                Math.abs(relAngle) < 90 && memory.targetPowerupDistance < ARENA_WIDTH / 4 ||
                Math.abs(relAngle) < 180 && memory.targetPowerupDistance < ARENA_WIDTH / 8 ||
                memory.targetPowerupDistance < MAX_ACTUAL_SPEED * 10
            ) && memory.targetPowerupDistance < getDistance(tank.x, tank.y, closestPowerupToTarget.x, closestPowerupToTarget.y);

            const targetSpeedForEta = Math.max(Math.abs(target.speed || 0) * MAX_ACTUAL_SPEED, MAX_ACTUAL_SPEED * 0.5);
            const targetEta = distFromActualTarget / targetSpeedForEta;
            const myMissileEta = tank.distanceTo(closestPowerupToTarget.x, closestPowerupToTarget.y) / MISSILE_SPEED;
            const isAboutToPickUp = (
                distFromActualTarget <= target.size * 4.5 ||
                distFromPredicted <= target.size * 4.5 ||
                (
                    memory.targetSeekingPowerup && 
                    targetEta <= closestPowerupToTarget.duration && 
                    targetEta <= myMissileEta + 10
                )
            );

            if (memory.targetSeekingPowerup) {
                intent = `Defending ${closestPowerupToTarget.type}`;
                targetAngleToRef = normalizeAngle(180 + memory.targetPowerupAngle - finalAngleToTarget);
                targetDistToRef = memory.targetPowerupDistance;
                targetDistToRefNorm = targetDistToRef / MAX_DISTANCE;
            }

            if (Math.abs(relAngle) < 15 && isAboutToPickUp) {
                intent = `Destroying ${closestPowerupToTarget.type}`;
                imminentPowerupToDestroy = closestPowerupToTarget;
            }
        }

        // 6.5 Apply biases and turn gun to desired angle
        const myDistToTarget = Math.max(1, predicted.distance);
        const escapeWindowDegrees = (targetDistToRef / myDistToTarget) * DEGREES;
        const maxAimBias = 30 * (myDistToTarget / MAX_DISTANCE);
        const maxDynamicBias = Math.min(maxAimBias, escapeWindowDegrees);
        const finalAimBias = ((targetAngleToRef > 0) ? -aimOffset : aimOffset) * maxDynamicBias;
        const angleToPowerup = imminentPowerupToDestroy
            ? tank.angleTo(imminentPowerupToDestroy.x, imminentPowerupToDestroy.y)
            : null;
        let desiredGunAngle = imminentPowerupToDestroy
            ? normalizeAngle(angleToPowerup - (tank.bodyAim + tank.gunAim))
            : normalizeAngle(finalAngleToTarget + finalAimBias) - (tank.bodyAim + tank.gunAim);
        desiredGunAngle = normalizeAngle(desiredGunAngle);        
        tank.gunTurn = clamp(desiredGunAngle / MAX_GUN_TURN_DEGREES, -1, 1);

        // 6.6 Firing logic
        const isSmart = tank.powerup.type === "smart missiles";
        let aimThreshold = 10 - 9 * Math.sqrt(target.distance / MAX_DISTANCE);
        if (isSmart) aimThreshold *= 1.1;
        if (imminentPowerupToDestroy) aimThreshold = 0.5;
        const gunError = Math.abs(desiredGunAngle);
        if (gunError < aimThreshold) {
            if (imminentPowerupToDestroy && tank.energy > MAX_MISSILE_ENERGY * 1.2) {
                tank.message = `Destroying ${imminentPowerupToDestroy.type}`;
                tank.fire(MAX_MISSILE_ENERGY);
                firedThisTick = true;
            } else if (!firedThisTick) {
                const distanceFactor = Math.max(0.1, 1 - normalizedTargetDistance);
                const trajectoryFactor = 1 - Math.abs(targetPerpComponent);
                const precisionFactor = (aimThreshold - gunError) / aimThreshold;
                let firePower = MAX_MISSILE_ENERGY * (1.25 + 1.75 * recentAccuracy); 
                if (target.vulnerability > 0.5) firePower *= 1 + target.vulnerability;
                if (tank.powerup.type === "guncool") firePower /= 2; 
                if (tank.powerup.type === "firepower") firePower *= 2;
                if (tank.powerup.type === "repair") firePower *= 3;
                if (isSmart) firePower *= 5;
                firePower *= (trajectoryFactor * 0.75 + 0.25);
                firePower *= (distanceFactor ** 2 * 0.9 + 0.1);
                firePower *= (precisionFactor * 0.1 + 0.9);
                firePower = Math.min(MAX_MISSILE_ENERGY, firePower);
                const doubleFirepower = tank.powerup.type === "firepower" ? 2 : 1;
                const energyInMissile = firePower * MISSILE_ENERGY_MULTIPLIER * doubleFirepower;
                const energyToTravel = (predicted.distance / MISSILE_SPEED) * MISSILE_FLIGHT_COST;
                const maxEnergyNeeded = predicted.energy / MISSILE_ENERGY_MULTIPLIER;
                const costToMe = firePower / tank.energy;
                const costToTarget = Math.max(0, energyInMissile - energyToTravel) / target.energy;
                const depletionRate = costToMe / costToTarget * Math.max(0.1, recentAccuracy);
                const energyRatio = tank.energy / target.energy;
                const missileEnergyOk = energyInMissile - energyToTravel > target.energy / 50;
                const hasGoodShot = depletionRate < energyRatio && missileEnergyOk;
                const suppressiveFire = !hasGoodShot && target.speed === 0 && Math.random() > 0.9;
                const holdFire = (
                    tank.powerup.type === "airstrike" && 
                    trajectoryFactor * distanceFactor * precisionFactor < 0.75 &&
                    distanceFactor < 0.5 &&
                    !imminentPowerupToDestroy
                );
                if (!holdFire && (hasGoodShot || suppressiveFire)) {
                    if (suppressiveFire) {
                        intent = `Suppressing regeneration`;
                        firePower = 1 + 5 * trajectoryFactor; 
                    }
                    if (intent.startsWith("Defending")) {
                        firePower *= 0.1 + 0.9 * targetDistToRefNorm;
                    }
                    if (target.distance < MISSILE_SPEED * (4 + 2 * trajectoryFactor)) { 
                        firePower = MAX_MISSILE_ENERGY;
                    }
                    tank.message = intent;
                    const killShotPower = (maxEnergyNeeded + energyToTravel) * 1.05;
                    firePower = Math.min(firePower, killShotPower);
                    tank.fire(firePower);
                    firedThisTick = true;
                }
                else {
                    tank.message = `Targeting ${target.name}`;
                }
            }
        }
        eventRecord.iteration = tank.iteration;
        memory.targetHistory.push(eventRecord);
        memory.target = eventRecord;
    } 
    
    // 6.7 Scan for lost target
    else if (tank.radarAim === 0) {
        tank.radarTurn = 1;
    }

    // --- 7. NAVIGATION ---
    // 7.1 Missile Evasion
    let missileThreats = 0;
    for (const m of incomingMissiles) {
        const missileAngle = tank.angleTo(m.x, m.y);
        const relativeAngle = normalizeAngle(missileAngle - m.aim);
        let strafeSide = Math.sign(relativeAngle) || 1; 
        const testAngle = (missileAngle + (90 * strafeSide)) * RADIANS;
        const testX = tank.x + Math.cos(testAngle) * MAX_ACTUAL_SPEED;
        const testY = tank.y + Math.sin(testAngle) * MAX_ACTUAL_SPEED;
        if (arena.nearestWallDistance(testX, testY) < memory.wallSafetyBuffer) {
            strafeSide *= -1;
        }
        const normalizedDistance = m.distance / MAX_DISTANCE;
        const strafeAmount = clamp(Math.pow(1 - normalizedDistance, 2) * 3, 0, 1);
        const evasionAngle = (missileAngle + (90 * strafeSide * strafeAmount)) * RADIANS;
        const repulsionForce = weights.missiles * (1 + m.priority);        
        applyForce(evasionAngle, repulsionForce);
        missileThreats += m.energy;
    }

    // 7.2 Powerup Seeking and Gatekeeping
    let seekingPowerups = 0;
    let denyingPowerup = 0;
    const missileVectors = tank.detectedMissiles.map(m => ({
        x: m.x,
        y: m.y,
        vx: MISSILE_SPEED * Math.cos(m.aim * RADIANS),
        vy: MISSILE_SPEED * Math.sin(m.aim * RADIANS),
    }));
    for (const p of memory.powerups) {
        // Powerup seeking
        const enemy = memory.target || tank;        
        const energyRatio = tank.energy / (tank.energy + enemy.energy);
        const enemyAccess = 1 - getDistance(enemy.x, enemy.y, p.x, p.y) / MAX_DISTANCE;
        const myAccess = 1 - p.distance / MAX_DISTANCE;
        const canReachInTime = p.duration >= (p.distance / MAX_ACTUAL_SPEED);
        const powerupWallDist = arena.nearestWallDistance(p.x, p.y);
        let desparation = (1 - energyRatio) ** 2;
        const wallBuffer = MAX_ACTUAL_SPEED * (10 - 2 * desparation);
        const wallRisk = (powerupWallDist > wallBuffer) ? 0 : 1 - powerupWallDist / wallBuffer;
        let riskValue = (wallRisk + enemyAccess * enemy.energy / MAX_TANK_ENERGY) * (p.distance / MAX_DISTANCE); 
        let rewardValue = (myAccess * tank.energy / MAX_TANK_ENERGY) * (p.amount / MAX_POWERUP_AMOUNT);
        if (p.type === "energy" && energyRatio < 0.5) desparation *= 1.5;
        let worthRisk = powerupWeights[p.type] * (rewardValue + desparation) > riskValue * 2;
        if ((p.type === "energy" || p.type === "repair") && p.amount > missileThreats) {
            worthRisk = true;
        }
        // Consider your current power up
        if (tank.powerup.amount > 0 && tank.powerup.type) {
            const powerupNow = tank.powerup.amount * powerupWeights[tank.powerup.type];
            const powerupThen = p.amount * powerupWeights[p.type];
            if (powerupNow > powerupThen) worthRisk = false;
        }
        // Try to get it if it's worth the risk 
        if (worthRisk && canReachInTime && powerupWallDist > wallBuffer) {
            tank.message = `Seeking ${p.type}`;
            const angleToP = tank.angleTo(p.x, p.y) * RADIANS;
            const attractionForce = weights.powerups / Math.max(1, p.distance);
            applyForce(angleToP, attractionForce);
            seekingPowerups++;
        }
        // Powerup gatekeeping
        else if (riskValue < 0.5 * energyRatio || desparation > 0.75) {
            let highestScore = -Infinity;
            let bestOrbitAngle = 0;
            const initialWallDist = arena.nearestWallDistance(tank.x, tank.y);
            const effectiveSpeed = Math.max(MAX_ACTUAL_SPEED * 0.1, Math.abs(tank.actualSpeed));
            const iterations = Math.min(Math.ceil(MAX_DISTANCE / MAX_ACTUAL_SPEED), Math.floor(initialWallDist / effectiveSpeed));
            for (let dir = -90; dir < 90; dir += 30) {
                const testAngleRad = (enemy.angleTo + dir) * RADIANS;
                const stepX = Math.cos(testAngleRad) * MAX_ACTUAL_SPEED;
                const stepY = Math.sin(testAngleRad) * MAX_ACTUAL_SPEED;
                let score = 0;
                let simX = tank.x;
                let simY = tank.y;
                for (let i = 1; i <= iterations; i++) {
                    simX += stepX;
                    simY += stepY;
                    if (!arena.contains(simX, simY, tank.size * 2.5)) {
                        score = -Infinity;
                        break; 
                    }
                    const wallDist = arena.nearestWallDistance(simX, simY);
                    score -= (1 - wallDist / (ARENA_WIDTH / 2)) ** 2 * weights.walls;
                    const distToP = getDistance(simX, simY, p.x, p.y);
                    score += (1 - distToP / MAX_DISTANCE) ** 2 * weights.powerups;
                    if (distToP < tank.size * 2.5) score += weights.powerups * 10;
                    const distToEnemy = getDistance(simX, simY, enemy.x, enemy.y);
                    score -= (1 - distToEnemy / MAX_DISTANCE) ** 2 * weights.targets;
                    let hitMissile = false;
                    for (let mIdx = 0; mIdx < missileVectors.length; mIdx++) {
                        const mv = missileVectors[mIdx];
                        const mSimX = mv.x + i * mv.vx;
                        const mSimY = mv.y + i * mv.vy;
                        const distToM = getDistance(simX, simY, mSimX, mSimY);
                        score -= (1 - distToM / MAX_DISTANCE) ** 2 * weights.missiles;
                        if (distToM < tank.size * 2.5) {
                            score = -Infinity;
                            hitMissile = true;
                            break;
                        }
                    }
                    if (hitMissile) break;
                }
                if (score > highestScore) {
                    highestScore = score;
                    bestOrbitAngle = testAngleRad;
                }
            }
            if (highestScore > 0) {
                denyingPowerup = true;
                applyForce(bestOrbitAngle, weights.powerups);
            }
        } 
    }

    // --- 7.3 Target Distancing & Centering ---
    let targetThreats = 0;
    if (target) {
        const targetAngleRad = tank.angleTo(target.x, target.y) * RADIANS;
        const targetEnergyRatio = target.energy / (tank.energy + target.energy); 
        let idealDistance = MAX_DISTANCE * Math.max(0, recentAccuracy * targetEnergyRatio);
        idealDistance *= Math.max(0, 1 - target.vulnerability);
        let radialForce = (target.distance - idealDistance) / 10;
        radialForce = clamp(radialForce, -weights.targets, weights.targets);
        applyForce(targetAngleRad, radialForce);
        const orbitAngle1 = targetAngleRad + (Math.PI / 2);
        const orbitAngle2 = targetAngleRad - (Math.PI / 2);
        const posX1 = tank.x + Math.cos(orbitAngle1) * MAX_ACTUAL_SPEED;
        const posY1 = tank.y + Math.sin(orbitAngle1) * MAX_ACTUAL_SPEED;
        const posX2 = tank.x + Math.cos(orbitAngle2) * MAX_ACTUAL_SPEED;
        const posY2 = tank.y + Math.sin(orbitAngle2) * MAX_ACTUAL_SPEED;
        const distToCenter1 = getDistance(posX1, posY1, 0, 0);
        const distToCenter2 = getDistance(posX2, posY2, 0, 0);
        const bestOrbitAngle = distToCenter1 < distToCenter2 ? orbitAngle1 : orbitAngle2;
        const centerDist = getDistance(tank.x, tank.y, 0, 0);
        const orbitStrength = clamp(centerDist / 10, 0, weights.targets);
        applyForce(bestOrbitAngle, orbitStrength);
        if (target.distance < Math.max(tank.size * 3, idealDistance / 4)) {
            targetThreats++;
        }
    }

    // 7.4 Wall Avoidance
    let desiredSpeed = 1;
    let nearWall = false;
    const wallDist = arena.nearestWallDistance(tank.x, tank.y);
    const wallAngle = arena.nearestWallAngle(tank.x, tank.y);
    const turningDistance = Math.abs(tank.speed) * 180 / MAX_BODY_TURN_DEGREES;
    const wallSafetyMargin = tank.size * 3.5 + turningDistance;
    memory.wallSafetyBuffer = wallSafetyMargin;
    if (wallDist < wallSafetyMargin) {
        nearWall = true;
        tank.message = "Avoiding wall";
        const awayAngleRad = (wallAngle + 180) * RADIANS;
        const bufferZone = 1 + 2 * Math.abs(tank.speed);
        const severityFactor = 1 - wallDist / (wallSafetyMargin * bufferZone);
        applyForce(awayAngleRad, weights.walls * severityFactor);
        const isReversing = Math.abs(normalizeAngle(getAngle(0, 0, forceX, forceY) - tank.bodyAim)) > 90;
        const travelAngle = isReversing ? normalizeAngle(tank.bodyAim + 180) : tank.bodyAim;
        const relativeWallAngle = normalizeAngle(wallAngle - travelAngle);
        if (Math.abs(relativeWallAngle) < 90) {
            desiredSpeed = (1 - severityFactor) ** 2;
        }
    }

    // --- 8. Apply Force Vectors ---
    const forceMagnitude = Math.min(100, getDistance(0, 0, forceX, forceY));
    memory.avgForceMagnitude = lerp(memory.avgForceMagnitude, forceMagnitude, 0.8);
    if (forceMagnitude > memory.avgForceMagnitude * 0.01) {
        const desiredBodyAngle = getAngle(0, 0, forceX, forceY);
        let bodyTurnDiff = normalizeAngle(desiredBodyAngle - tank.bodyAim);        
        tank.speed = desiredSpeed;
        if (Math.abs(bodyTurnDiff) > 90) {
            bodyTurnDiff = normalizeAngle(desiredBodyAngle - (180 + tank.bodyAim));
            tank.speed *= -1;
        }
        tank.bodyTurn = clamp(bodyTurnDiff / MAX_BODY_TURN_DEGREES, -1, 1);
    }
    // 8.1 Counter-steer gun to maintain aim while body turns
    tank.gunTurn -= tank.bodyTurn * MAX_BODY_TURN_DEGREES / MAX_GUN_TURN_DEGREES;
    // 8.2 Handle radar scans (if radar isn't aligned with gun continue to rotate in the same direction until it is.)
    if (Math.abs(tank.radarAim) > 0) tank.radarTurn = Math.sign(tank.radarAim);

    // 9. Energy Conservation
    memory.urgency = clamp(forceMagnitude / memory.avgForceMagnitude, 0, 1);
    const energyGoalMultiplier = 0.95 + clamp(tank.iteration / 500, 0, 0.05);
    const energyGoal = Math.min(MAX_TANK_ENERGY * energyGoalMultiplier, (memory.target || tank).energy * 3);
    const hasLowEnergy = tank.energy < energyGoal;
    const hasObjectives = nearWall || missileThreats || targetThreats || vulnerableTargets || seekingPowerups || denyingPowerup; 
    // 9.1 Stall to regenerate energy if no objectives
    if (hasLowEnergy && !hasObjectives) {
        tank.speed = 0;
    }
    // 9.2 Scale speed with urgency of objectives
    else if (hasLowEnergy) {
        tank.speed *= memory.urgency;
    }

    if (messageOverride) tank.message = messageOverride;

    return tank;
}
