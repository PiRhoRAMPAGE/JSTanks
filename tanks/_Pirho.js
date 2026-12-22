
function main(tank, arena) {
    const mem = tank.retained;

    // --- 1. HELPER UTILITIES ---
    // 1.1 Applies forces to force vectors
    const applyForce = (forceVector, directionRad, magnitude) => {
        forceVector.x += Math.cos(directionRad) * magnitude;
        forceVector.y += Math.sin(directionRad) * magnitude;
    };

    // 1.2 Predicts the future position of a tank or missile with refined history analysis
    const predictPosition = (t, iterations, historyKey = 'targetHistory') => {
        let predicted = { ...t };
        const initialTrajectory = t.bodyAim || t.aim;
        const history = mem[historyKey];
        const recentStates = history.slice(-10); // Increased sample size
        let avgRotationRate = 0;
        let avgSpeed = 0;
        let weightSum = 0;

        // Weighted average for smoother prediction
        recentStates.forEach((state, i) => {
            const weight = i + 1; // Give more weight to recent states
            weightSum += weight;
            if (i > 0) {
                const prevState = recentStates[i - 1];
                const stateAim = state.bodyAim || state.aim;
                const prevAim = prevState.bodyAim || prevState.aim;
                avgRotationRate += normalizeAngle(stateAim - prevAim) * weight;
                avgSpeed += state.actualSpeed * weight;
            }
        });

        if (weightSum > 0) {
            avgRotationRate /= weightSum;
            avgSpeed /= weightSum;
        } else {
            avgSpeed = t.actualSpeed; // Fallback if no history
        }

        let currentRotation = initialTrajectory * RADIANS;
        const stepRotation = avgRotationRate * RADIANS;

        for (let i = 0; i < iterations; i++) {
            let vx = Math.cos(currentRotation) * avgSpeed;
            let vy = Math.sin(currentRotation) * avgSpeed;

            // Boundary checks for tanks
            if (t.bodyAim) {
                const nextX = predicted.x + vx;
                const nextY = predicted.y + vy;
                if (nextX - tank.size < MIN_X || nextX + tank.size > MAX_X) vx = 0;
                if (nextY - tank.size < MIN_Y || nextY + tank.size > MAX_Y) vy = 0;
            }

            predicted.x += vx;
            predicted.y += vy;
            currentRotation += stepRotation;
        }
        predicted.angleTo = tank.angleTo(predicted.x, predicted.y);
        predicted.distance = tank.distanceTo(predicted.x, predicted.y);
        predicted.energy -= Math.abs(avgSpeed) * iterations * MOVEMENT_COST_MULTIPLIER; // More accurate energy cost
        return predicted;
    };

    // 1.3 Calculates perpendicular component of target trajectory
    const getPerpendicularComponent = (t) => {
        const angleDifference = normalizeAngle(t.angleTo - t.bodyAim);
        return Math.sin(angleDifference * RADIANS);
    };

    // 1.4 Caclulates recent accuracy over specified number of frames
    const getRecentAccuracy = (frames) => {
        const allMissiles = Object.values(tank.missiles);
        const recentMissiles = allMissiles.filter(m => (tank.iteration - m.iterationFired) <= frames);
        const completedShots = recentMissiles.filter(m => m.hit || m.miss);
        if (completedShots.length === 0) return 0.5;
        const hits = completedShots.filter(m => m.hit).length;
        return hits / completedShots.length;
    };

    // --- 2. INITIALIZATION ---
    if (!mem.init) {
        mem.target = tank; // Self-reference until target is found
        mem.powerupsSeen = 0;
        mem.powerupsCollected = 0;
        mem.powerupsCollectedByTarget = 0;
        mem.powerups = [];
        mem.targetHistory = [];
        mem.missileHistory = []; // Track missile history for prediction
        mem.timeTillRadarSweep = 0;
        mem.lastForceMagnitude = 0;
        mem.avgForceMagnitude = 0;
        mem.wallSafetyBuffer = MAX_ACTUAL_SPEED * 15; // Increased buffer
        mem.collisionCooldown = 0;
        mem.init = true;
    }

    // --- 3. AESTHETICS ---
    tank.color = "#4CAF50"; // Green for Pirho, symbolizing growth and evolution
    tank.fillColor = "#212121";
    tank.indicator.color = "#FFC107"; // Amber for alertness
    tank.indicator.intensity = (tank.iteration >> 2) & 1;

    // --- 4. DATA COLLECTION ---
    // 4.1 Collect Missile Data
    const incomingMissiles = tank.detectedMissiles.filter(m => {
        const safetyBuffer = tank.size * 3.0; // Larger safety buffer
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
            0.60 * (1 - (m.distance / MAX_DISTANCE) ** 2) + // Increased distance weight
            0.30 * (1 - (distAtCpa / safetyBuffer) ** 2) +
            0.10 * (m.energy / MAX_MISSILE_ENERGY)
        );
        return distAtCpa < safetyBuffer;
    }).sort((a, b) => b.priority - a.priority);

    // 4.2 Collect Powerup Data
    mem.powerups = mem.powerups.filter(p => {
        p.duration--;
        p.distance = tank.distanceTo(p.x, p.y);
        let isCollected = tank.powerupCollected || p.distance < tank.size * 2;
        if (isCollected) mem.powerupsCollected++;
        if (!isCollected && tank.detectedTanks.length > 0) {
            isCollected = tank.detectedTanks.some(enemy => {
                const distToEnemy = getDistance(enemy.x, enemy.y, p.x, p.y);
                if (distToEnemy <= enemy.size * 2) {
                    mem.powerupsCollectedByTarget++;
                    return true;
                }
                return false;
            });
        }
        const isExpired = p.duration <= 0;
        return !isCollected && !isExpired;
    });

    mem.timeTillRadarSweep--;
    const powerupsCollectedByMe = mem.powerupsCollected;
    const powerupsCollectedTotal = mem.powerupsCollected + mem.powerupsCollectedByTarget;
    const powerupFitness = powerupsCollectedByMe / Math.max(1, powerupsCollectedTotal);
    const scanInterval = Math.floor(30 + 15 * (1 - powerupFitness)); // More aggressive scanning if falling behind
    if (tank.iteration % scanInterval === 0 || tank.radarAim !== 0) {
        tank.radarTurn = Math.sign(tank.radarAim) || 1;
    }

    tank.detectedPowerups.forEach(newP => {
        const exists = mem.powerups.find(p => p.x === newP.x && p.y === newP.y);
        if (!exists) {
            mem.powerupsSeen++;
            mem.powerups.push(newP)
        } else exists.duration = newP.duration;
    });
    mem.powerups.sort((a, b) => {
        const travelTimeA = a.distance / MAX_ACTUAL_SPEED;
        const travelTimeB = b.distance / MAX_ACTUAL_SPEED;
        const reachA = clamp((a.duration - travelTimeA) / a.duration, 0, 1);
        const reachB = clamp((b.duration - travelTimeB) / b.duration, 0, 1);
        const distWeightA = 1 - a.distance / MAX_DISTANCE;
        const distWeightB = 1 - b.distance / MAX_DISTANCE;
        const amountA = a.amount / MAX_POWERUP_AMOUNT;
        const amountB = b.amount / MAX_POWERUP_AMOUNT;
        
        // Prioritize energy/repair more aggressively if low on energy
        const energyDesperationA = (tank.energy < MAX_TANK_ENERGY / 3 && (a.type === "energy" || a.type === "repair")) ? 2 : 1;
        const energyDesperationB = (tank.energy < MAX_TANK_ENERGY / 3 && (b.type === "energy" || b.type === "repair")) ? 2 : 1;

        a.priority = distWeightA * distWeightA * amountA * reachA * energyDesperationA;
        b.priority = distWeightB * distWeightB * amountB * reachB * energyDesperationB;
        return b.priority - a.priority;
    });

    // --- 5. TARGET ENGAGEMENT ---
    const recentAccuracy = getRecentAccuracy(50);
    let target = mem.target; // Use retained target by default
    if (tank.detectedTanks.length > 0) {
        target = tank.detectedTanks.sort((a, b) => {
            a.priority = (1 - a.distance / MAX_DISTANCE) * (1 - a.energy / MAX_TANK_ENERGY);
            b.priority = (1 - b.distance / MAX_DISTANCE) * (1 - b.energy / MAX_TANK_ENERGY);
            return b.priority - a.priority;
        })[0];
        mem.target = target;
    }

    let forceVector = { x: 0, y: 0 };
    let messageOverride = false;

    if (target) {
        // 5.1 Calculate target vulnerability (more aggressive)
        const cornerThreshold = MAX_DISTANCE / 5;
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
        const wallThreshold = MAX_DISTANCE / 8;
        const wallFactor = (Math.min(targetWallDist, wallThreshold) / wallThreshold);
        target.energyRatio = target.energy / (tank.energy + target.energy);
        target.vulnerability = (
            // Spatial factors - 50%
            0.30 * (1 - cornerFactor ** 2) +
            0.20 * (1 - wallFactor * Math.min(0.2, wallAngleFactor)) + // More sensitive to wall angle
            // Target status factors - 30%
            0.30 * (1 - target.energyRatio) +
            // Probability of hit factors - 20%
            0.10 * (1 - Math.abs(getPerpendicularComponent(target))) +
            0.05 * (1 - target.distance / MAX_DISTANCE) +
            0.03 * (recentAccuracy) +
            0.02 * (1 - Math.abs(target.speed))
        ) ** 2;
        if (target.vulnerability > 0.6) { // Higher threshold for vulnerability message
            messageOverride = `${target.name} vulnerable`;
        }

        // 5.2 Predictive aiming (even more robust)
        let predicted = { ...target };
        let missileTime = target.distance / MISSILE_SPEED;
        let gunWorldAngle = tank.bodyAim + tank.gunAim;
        let turretTurnTime = Math.abs(normalizeAngle(target.angleTo - gunWorldAngle)) / MAX_GUN_TURN_DEGREES;

        for (let i = 0; i < 15; i++) { // Increased iterations for accuracy
            const lastPredicted = { ...predicted };
            const prediction = predictPosition(target, missileTime + turretTurnTime);
            predicted.x = lastPredicted.x + (prediction.x - lastPredicted.x) / 1.5; // Smoother adjustment
            predicted.y = lastPredicted.y + (prediction.y - lastPredicted.y) / 1.5;

            const newDist = tank.distanceTo(predicted.x, predicted.y);
            missileTime = newDist / MISSILE_SPEED;
            const angleToNewSpot = tank.angleTo(predicted.x, predicted.y);
            turretTurnTime = Math.abs(normalizeAngle(angleToNewSpot - gunWorldAngle)) / MAX_GUN_TURN_DEGREES;

            if (getDistance(lastPredicted.x, lastPredicted.y, predicted.x, predicted.y) < MAX_ACTUAL_SPEED / 4) { // Tighter convergence
                break;
            }
        }

        // 5.3 Wall-pinning and Powerup denial logic (integrated with potential field)
        const normalizedTargetDistance = predicted.distance / MAX_DISTANCE;
        const aimOffset = (0.75 - normalizedTargetDistance / 2) * (normalizedTargetDistance ** 2);
        const finalAngleToTarget = tank.angleTo(predicted.x, predicted.y);
        targetWallAngle = arena.nearestWallAngle(predicted.x, predicted.y);
        let targetAngleToRef = normalizeAngle(targetWallAngle - finalAngleToTarget);

        if (mem.powerups.length > 0) {
            const closestPowerupToTarget = mem.powerups.reduce((prev, curr) => {
                const distToPrev = getDistance(predicted.x, predicted.y, prev.x, prev.y);
                const distToCurr = getDistance(predicted.x, predicted.y, curr.x, curr.y);
                return (distToCurr < distToPrev) ? curr : prev;
            });
            const targetPowerupDistance = getDistance(predicted.x, predicted.y, closestPowerupToTarget.x, closestPowerupToTarget.y);
            const targetPowerupAngle = normalizeAngle(getAngle(closestPowerupToTarget.x, closestPowerupToTarget.y, predicted.x, predicted.y));
            const relAngle = normalizeAngle(targetPowerupAngle - normalizeAngle(predicted.bodyAim * Math.sign(predicted.speed)));

            const targetSeekingPowerup = (
                Math.abs(relAngle) < 10 || // Tighter angle for seeking
                Math.abs(relAngle) < 20 && targetPowerupDistance < ARENA_WIDTH / 2 ||
                Math.abs(relAngle) < 60 && targetPowerupDistance < ARENA_WIDTH / 4 ||
                targetPowerupDistance < MAX_ACTUAL_SPEED * 15 // Longer range for direct pursuit
            ) && targetPowerupDistance < tank.distanceTo(closestPowerupToTarget.x, closestPowerupToTarget.y);

            if (targetSeekingPowerup) {
                messageOverride = `Denying ${closestPowerupToTarget.type} from ${target.name}`;
                targetAngleToRef = normalizeAngle(180 + targetPowerupAngle - finalAngleToTarget);
                // Apply a force to position ourselves to deny
                applyForce(forceVector, normalizeAngle(targetPowerupAngle + 180) * RADIANS, 15000);
            }
        }

        // 5.4 Apply biases and turn gun to desired angle
        const myDistToTarget = Math.max(1, predicted.distance);
        const escapeWindowDegrees = (arena.nearestWallDistance(predicted.x, predicted.y) / myDistToTarget) * DEGREES;
        const maxDynamicBias = Math.min(45, escapeWindowDegrees); // Increased bias potential
        const finalAimBias = ((targetAngleToRef > 0) ? -aimOffset : aimOffset) * maxDynamicBias;
        let desiredGunAngle = normalizeAngle(finalAngleToTarget + finalAimBias) - (tank.bodyAim + tank.gunAim);
        desiredGunAngle = normalizeAngle(desiredGunAngle);
        tank.gunTurn = clamp(desiredGunAngle / MAX_GUN_TURN_DEGREES, -1, 1);

        // 5.5 Firing logic (more aggressive and energy-aware)
        const aimThreshold = 8 - 7 * Math.sqrt(target.distance / MAX_DISTANCE); // Tighter aim threshold
        const gunError = Math.abs(desiredGunAngle);
        if (gunError < aimThreshold) {
            const distanceFactor = Math.max(0.05, 1 - normalizedTargetDistance); // More sensitive to close range
            const trajectoryFactor = 1 - Math.abs(getPerpendicularComponent(target));
            const precisionFactor = (aimThreshold - gunError) / aimThreshold;
            let firePower = MAX_MISSILE_ENERGY * (1.5 + 2.0 * recentAccuracy); // More powerful base fire
            if (target.vulnerability > 0.5) firePower *= 1.5 + target.vulnerability; // Significantly increased for vulnerable targets

            // Powerup specific firing bonuses
            if (tank.powerup.type === "guncool") firePower *= 1.5; // Use guncool for more rapid fire
            if (tank.powerup.type === "firepower") firePower *= 2.5; // Major firepower boost
            if (tank.powerup.type === "repair") firePower *= 3; // Desperation fire with repair
            if (tank.powerup.type === "smart missiles") firePower *= 5; // Obliterate with smart missiles

            firePower *= (trajectoryFactor * 0.8 + 0.2); // Emphasize trajectory
            firePower *= (distanceFactor ** 2 * 0.95 + 0.05); // Stronger distance scaling
            firePower *= (precisionFactor * 0.2 + 0.8); // Higher precision emphasis
            firePower = Math.min(MAX_MISSILE_ENERGY, firePower);

            const energyInMissile = firePower * MISSILE_ENERGY_MULTIPLIER;
            const energyToTravel = (predicted.distance / MISSILE_SPEED) * MISSILE_FLIGHT_COST;
            const maxEnergyNeeded = predicted.energy / MISSILE_ENERGY_MULTIPLIER;
            const costToMe = firePower / tank.energy;
            const costToTarget = Math.max(0.01, energyInMissile - energyToTravel) / target.energy; // Avoid division by zero
            const depletionRate = costToMe / costToTarget * Math.max(0.2, recentAccuracy); // More aggressive depletion consideration
            const energyRatio = tank.energy / Math.max(0.01, target.energy);
            const missileEnergyOk = energyInMissile - energyToTravel > target.energy / 40; // Lower threshold for "ok" shot
            const hasGoodShot = depletionRate < energyRatio * 1.2 && missileEnergyOk; // Slightly more forgiving on energy ratio
            const suppressiveFire = !hasGoodShot && target.speed === 0 && Math.random() > 0.8; // More suppressive fire

            if (hasGoodShot || suppressiveFire) {
                if (suppressiveFire) {
                    messageOverride = `Suppressing ${target.name}`;
                    firePower = 5 + 10 * trajectoryFactor; // Increased suppressive firepower
                }
                if (messageOverride && messageOverride.startsWith("Denying")) {
                    firePower *= 0.2 + 0.8 * (arena.nearestWallDistance(target.x, target.y) / MAX_DISTANCE);
                }
                if (target.distance < MISSILE_SPEED * (5 + 3 * trajectoryFactor)) { // Closer range, higher fire power
                    firePower = MAX_MISSILE_ENERGY;
                }
                tank.message = messageOverride || `Engaging ${target.name}`;
                const travelTax = (predicted.distance / MISSILE_SPEED) * MISSILE_FLIGHT_COST;
                const killShotPower = (maxEnergyNeeded + travelTax) * 1.1; // More aggressive kill shot
                firePower = Math.min(firePower, killShotPower);
                tank.fire(firePower);
            } else {
                tank.message = `Targeting ${target.name}`;
            }
        }
        mem.targetHistory.push({ ...target, predicted: predicted, iteration: tank.iteration });
        if (mem.targetHistory.length > 150) mem.targetHistory.shift(); // Longer history
    } else if (tank.radarAim === 0) {
        tank.gunTurn = 1;
    }

    // --- 6. NAVIGATION ---
    // 6.1 Missile Evasion (more aggressive and wall-aware)
    for (const m of incomingMissiles) {
        const missileAngle = tank.angleTo(m.x, m.y);
        const relativeAngle = normalizeAngle(missileAngle - m.aim);
        let strafeSide = Math.sign(relativeAngle) || (Math.random() > 0.5 ? 1 : -1); // Random direction if perfectly aligned

        const testAngle = (missileAngle + (90 * strafeSide)) * RADIANS;
        const testX = tank.x + Math.cos(testAngle) * MAX_ACTUAL_SPEED * 2; // Test further out
        const testY = tank.y + Math.sin(testAngle) * MAX_ACTUAL_SPEED * 2;

        if (!arena.contains(testX, testY, tank.size * 2)) { // Check for wall collision with buffer
            strafeSide *= -1; // Reverse strafe if hitting wall
        }

        const normalizedDistance = m.distance / MAX_DISTANCE;
        const strafeAmount = clamp(Math.pow(1 - normalizedDistance, 2) * 4, 0.5, 1.5); // More aggressive strafing
        const evasionAngle = (missileAngle + (90 * strafeSide * strafeAmount)) * RADIANS;
        const repulsionForce = 30000 * (1 + m.priority); // Increased repulsion
        applyForce(forceVector, evasionAngle, repulsionForce);
    }

    // 6.2 Powerup Seeking and Gatekeeping (more sophisticated)
    for (const p of mem.powerups) {
        const enemy = mem.target || tank;
        const energyRatio = tank.energy / (tank.energy + enemy.energy);
        const enemyAccess = 1 - getDistance(enemy.x, enemy.y, p.x, p.y) / MAX_DISTANCE;
        const myAccess = 1 - tank.distanceTo(p.x, p.y) / MAX_DISTANCE;
        const canReachInTime = p.duration >= (p.distance / MAX_ACTUAL_SPEED);

        const powerupWallDist = arena.nearestWallDistance(p.x, p.y);
        let desperation = (1 - energyRatio) ** 2;
        const wallBuffer = MAX_ACTUAL_SPEED * (15 - 15 * desperation); // Dynamic wall buffer for powerups
        const wallRisk = (powerupWallDist > wallBuffer) ? 0 : 1 - powerupWallDist / wallBuffer;

        let riskValue = (wallRisk + enemyAccess * enemy.energy / MAX_TANK_ENERGY) * (p.distance / MAX_DISTANCE);
        let rewardValue = (myAccess * tank.energy / MAX_TANK_ENERGY) * (p.amount / MAX_POWERUP_AMOUNT);

        if ((p.type === "energy" || p.type === "repair") && tank.energy < MAX_TANK_ENERGY / 2) {
            desperation *= 2; // Double desperation for critical powerups
        }

        const powerupWeights = { "speed": 1.2, "energy": 1.5, "repair": 1.5, "armor": 1.0, "smart missiles": 1.1, "firepower": 1.0, "airstrike": 0.8, "guncool": 0.9, "satlink": 0.1 };
        let worthRisk = powerupWeights[p.type] * (rewardValue + desperation) > riskValue * 1.5; // More risk-tolerant

        if (worthRisk && canReachInTime) {
            tank.message = `Seeking ${p.type}`;
            const angleToP = tank.angleTo(p.x, p.y) * RADIANS;
            const attractionForce = 10000 / Math.max(1, p.distance); // Stronger attraction
            applyForce(forceVector, angleToP, attractionForce);
        } else if (riskValue < 0.6 * energyRatio || desperation > 0.8) { // More aggressive gatekeeping
            // Similar orbit logic as Rampage2.0, but with Pirho's improved prediction
            let highestScore = -Infinity;
            let bestOrbitAngle = 0;
            for (let dir = -90; dir < 90; dir += 30) {
                let simX = tank.x;
                let simY = tank.y;
                let score = 0;
                const testAngleRad = (enemy.angleTo + dir) * RADIANS;
                for (let i = 1; i <= 10; i++) { // Shorter simulation for faster response
                    simX += Math.cos(testAngleRad) * MAX_ACTUAL_SPEED;
                    simY += Math.sin(testAngleRad) * MAX_ACTUAL_SPEED;

                    if (!arena.contains(simX, simY, tank.size * 2)) {
                        score = -Infinity;
                        break;
                    }
                    const wallDist = arena.nearestWallDistance(simX, simY);
                    score -= (1 - wallDist / (ARENA_WIDTH / 2)) ** 2 * 1000; // Wall repulsion

                    const distToP = getDistance(simX, simY, p.x, p.y);
                    score += (1 - distToP / MAX_DISTANCE) ** 2 * 5000; // Powerup attraction
                    if (distToP < tank.size * 2.5) score += Infinity; // Strong immediate attraction

                    const distToEnemy = getDistance(simX, simY, enemy.x, enemy.y);
                    score -= (1 - distToEnemy / MAX_DISTANCE) ** 2 * 2000; // Target repulsion

                    incomingMissiles.forEach(m => { // Consider incoming missiles
                        const predictedM = predictPosition(m, i, 'missileHistory');
                        const distToM = getDistance(simX, simY, predictedM.x, predictedM.y);
                        score -= (1 - distToM / MAX_DISTANCE) ** 2 * 10000;
                        if (distToM < tank.size * 2.5) score = -Infinity;
                    });
                }
                if (score > highestScore) {
                    highestScore = score;
                    bestOrbitAngle = testAngleRad;
                }
            }
            if (highestScore > 0) {
                applyForce(forceVector, bestOrbitAngle, 12000); // Stronger gatekeeping force
            }
        }
    }

    // 6.3 Target Distancing & Centering (more dynamic)
    if (target) {
        const targetAngleRad = tank.angleTo(target.x, target.y) * RADIANS;
        const targetEnergyRatio = target.energy / (tank.energy + target.energy);
        let idealDistance = MAX_DISTANCE * Math.max(0.2, recentAccuracy * targetEnergyRatio * 1.5); // More dynamic ideal distance
        idealDistance *= Math.max(0.1, 1 - target.vulnerability);

        let radialForce = (target.distance - idealDistance) / 8; // More sensitive radial force
        radialForce = clamp(radialForce, -20000, 20000); // Increased force limits
        applyForce(forceVector, targetAngleRad, radialForce);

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
        const orbitStrength = clamp(centerDist / 8, 0, 15000); // Stronger centering
        applyForce(forceVector, bestOrbitAngle, orbitStrength);
    }

    // 6.4 Wall Avoidance (more proactive)
    let desiredSpeed = 1;
    const wallDist = arena.nearestWallDistance(tank.x, tank.y);
    const wallAngle = arena.nearestWallAngle(tank.x, tank.y);
    const turningDistance = Math.abs(tank.speed) * 180 / MAX_BODY_TURN_DEGREES;
    const wallSafetyMargin = tank.size * 4.0 + turningDistance * 1.5; // Increased safety margin
    mem.wallSafetyBuffer = wallSafetyMargin;

    if (wallDist < wallSafetyMargin) {
        tank.message = "Avoiding wall";
        const awayAngleRad = (wallAngle + 180) * RADIANS;
        const bufferZone = 1 + 3 * Math.abs(tank.speed); // More aggressive buffer zone
        const severityFactor = 1 - wallDist / (wallSafetyMargin * bufferZone);
        applyForce(forceVector, awayAngleRad, 25000 * severityFactor); // Increased repulsion from walls
        if (Math.abs(normalizeAngle(wallAngle - tank.bodyAim)) < 90) { // Only slow down if heading towards wall
            desiredSpeed = (1 - severityFactor) ** 3; // More aggressive slowdown
        }
    }

    // --- 7. APPLY FORCE VECTORS & ENERGY CONSERVATION ---
    const forceMagnitude = Math.min(30000, getDistance(0, 0, forceVector.x, forceVector.y)); // Higher max force
    mem.avgForceMagnitude = lerp(mem.avgForceMagnitude, forceMagnitude, 0.7); // Faster averaging
    if (forceMagnitude > mem.avgForceMagnitude * 0.005) { // More sensitive to small forces
        const desiredBodyAngle = getAngle(0, 0, forceVector.x, forceVector.y);
        const bodyTurnDiff = normalizeAngle(desiredBodyAngle - tank.bodyAim);
        tank.bodyTurn = clamp(bodyTurnDiff / MAX_BODY_TURN_DEGREES, -1, 1);
        tank.speed = desiredSpeed;
        if (Math.abs(bodyTurnDiff) > 90) {
            tank.bodyTurn *= -1;
            tank.speed *= -1;
        }
    }

    // 7.1 Counter-steer gun to maintain aim while body turns
    tank.gunTurn -= tank.bodyTurn * MAX_BODY_TURN_DEGREES / MAX_GUN_TURN_DEGREES;
    if (Math.abs(tank.radarAim) > 0) tank.radarTurn = Math.sign(tank.radarAim);

    // 7.2 Energy Conservation (more proactive and objective-driven)
    const energyGoalMultiplier = 0.90 + clamp(tank.iteration / 700, 0, 0.1); // Dynamic energy goal
    const energyGoal = Math.min(MAX_TANK_ENERGY * energyGoalMultiplier, (mem.target || tank).energy * 2.5);
    const hasLowEnergy = tank.energy < energyGoal;
    const hasCriticalObjectives = incomingMissiles.length > 0 || (target && target.vulnerability > 0.7) || (mem.powerups.length > 0 && mem.powerups[0].priority > 0.8);

    if (hasLowEnergy && !hasCriticalObjectives && mem.collisionCooldown === 0) { // Only stall if truly safe
        tank.speed = 0;
        tank.message = "Conserving energy";
    } else if (hasLowEnergy && !hasCriticalObjectives && mem.collisionCooldown > 0) { // Still move if recently collided
        tank.speed *= 0.5;
    } else if (hasLowEnergy) {
        tank.speed *= clamp(forceMagnitude / mem.avgForceMagnitude, 0.2, 1); // Scale speed with urgency
    }

    // 7.3 Handle Collisions
    if (tank.tankCollision || tank.missileCollision) {
        mem.collisionCooldown = 30; // Cooldown after collision
    }
    if (mem.collisionCooldown > 0) {
        mem.collisionCooldown--;
        tank.speed *= 0.7; // Reduce speed after collision
    }


    if (messageOverride) tank.message = messageOverride;

    tank.retained = mem;
    return tank;
}
