/**
 * Gemma.js - A highly advanced tank designed for JSTanks.
 * Named Gemma, meaning "gem" or "precious stone," representing its refined logic.
 * Optimized for energy conservation and aggressive tactical dominance.
 */
function main(tank, arena) {
    const mem = tank.retained;

    // --- 1. INITIALIZATION ---
    if (!mem.initialized) {
        tank.color = "#FFD700";      // Gold
        tank.fillColor = "#000000";  // Black
        tank.gunColor = "#FFD700";
        tank.radarColor = "#FF4500"; // OrangeRed
        mem.targetHistory = [];
        mem.initialized = true;
        mem.scanTimer = 0;
        mem.avgForceMagnitude = 0;
    }

    // --- 2. SENSING & DATA PROCESSING ---
    
    // Sort targets by a combination of distance and energy (vulnerability)
    const sortedTargets = tank.detectedTanks.sort((a, b) => {
        const scoreA = (1 - a.distance / MAX_DISTANCE) * (1.5 - a.energy / MAX_TANK_ENERGY);
        const scoreB = (1 - b.distance / MAX_DISTANCE) * (1.5 - b.energy / MAX_TANK_ENERGY);
        return scoreB - scoreA;
    });
    const target = sortedTargets[0];

    // Store target history for prediction
    if (target) {
        mem.targetHistory.push({
            x: target.x,
            y: target.y,
            speed: target.actualSpeed,
            angle: target.bodyAim,
            iteration: tank.iteration
        });
        if (mem.targetHistory.length > 10) mem.targetHistory.shift();
    } else {
        mem.targetHistory = [];
    }

    // Process missiles
    const incomingMissiles = tank.detectedMissiles.filter(m => {
        const dx = tank.x - m.x;
        const dy = tank.y - m.y;
        const mvx = Math.cos(m.aim * RADIANS) * MISSILE_SPEED;
        const mvy = Math.sin(m.aim * RADIANS) * MISSILE_SPEED;
        const dot = (dx * mvx + dy * mvy);
        if (dot < 0) return false; // Moving away
        
        // Closest point of approach
        const timeToCpa = dot / (MISSILE_SPEED * MISSILE_SPEED);
        const cpaX = m.x + mvx * timeToCpa;
        const cpaY = m.y + mvy * timeToCpa;
        const distAtCpa = getDistance(tank.x, tank.y, cpaX, cpaY);
        
        return distAtCpa < tank.size * 4; // Slightly larger buffer for safety
    }).sort((a, b) => a.distance - b.distance);

    // --- 3. NAVIGATION (Force Field Approach) ---
    let fx = 0, fy = 0;

    // 3.1 Avoid Walls
    const wallDist = arena.nearestWallDistance(tank.x, tank.y);
    const wallSafety = 60;
    if (wallDist < wallSafety) {
        const wallAngle = arena.nearestWallAngle(tank.x, tank.y);
        const push = (wallSafety - wallDist) * 5;
        fx += Math.cos((wallAngle + 180) * RADIANS) * push;
        fy += Math.sin((wallAngle + 180) * RADIANS) * push;
    }

    // 3.2 Avoid Missiles
    incomingMissiles.forEach(m => {
        const angleToMissile = getAngle(tank.x, tank.y, m.x, m.y);
        // Move perpendicular to the missile
        const sideAngle = angleToMissile + 90; 
        const push = (300 / (m.distance + 1)) * 100;
        fx += Math.cos(sideAngle * RADIANS) * push;
        fy += Math.sin(sideAngle * RADIANS) * push;
    });

    // 3.3 Stay at optimal range from target
    if (target) {
        const optimalDist = 180;
        const distErr = target.distance - optimalDist;
        const angleToTarget = getAngle(tank.x, tank.y, target.x, target.y);
        const pull = distErr * 1.5;
        fx += Math.cos(angleToTarget * RADIANS) * pull;
        fy += Math.sin(angleToTarget * RADIANS) * pull;
        
        // Circular motion around target (orbiting)
        const orbitPush = 40;
        fx += Math.cos((angleToTarget + 90) * RADIANS) * orbitPush;
        fy += Math.sin((angleToTarget + 90) * RADIANS) * orbitPush;
    } else {
        // Search pattern - move towards center
        const distToCenter = getDistance(tank.x, tank.y, 0, 0);
        const angleToCenter = getAngle(tank.x, tank.y, 0, 0);
        fx += Math.cos(angleToCenter * RADIANS) * (distToCenter * 0.2);
    }

    // 3.4 Seek Powerups
    const powerup = tank.detectedPowerups.sort((a, b) => a.distance - b.distance)[0];
    if (powerup) {
        const pull = 200;
        const angleToP = getAngle(tank.x, tank.y, powerup.x, powerup.y);
        fx += Math.cos(angleToP * RADIANS) * pull;
        fy += Math.sin(angleToP * RADIANS) * pull;
    }

    // Calculate movement parameters
    const forceMagnitude = getDistance(0, 0, fx, fy);
    mem.avgForceMagnitude = lerp(mem.avgForceMagnitude || 0, forceMagnitude, 0.1);
    
    const desiredAngle = Math.atan2(fy, fx) * DEGREES;
    const angleDiff = normalizeAngle(desiredAngle - tank.bodyAim);
    
    // --- 4. ENERGY CONSERVATION ---
    const energyGoal = target ? target.energy * 2.5 : MAX_TANK_ENERGY * 0.8;
    const isLowEnergy = tank.energy < energyGoal;
    
    // Check for urgent threats/objectives
    const hasThreats = incomingMissiles.length > 0 || wallDist < 30 || (target && target.distance < 80);
    const hasObjectives = powerup || (target && Math.abs(target.distance - 180) > 100);
    
    if (isLowEnergy && !hasThreats && !hasObjectives) {
        // Safe to regenerate
        tank.speed = 0;
        tank.bodyTurn = 0;
    } else {
        // Move according to forces
        if (Math.abs(angleDiff) > 90) {
            tank.bodyTurn = clamp(normalizeAngle(angleDiff + 180) / MAX_BODY_TURN_DEGREES, -1, 1);
            tank.speed = -1;
        } else {
            tank.bodyTurn = clamp(angleDiff / MAX_BODY_TURN_DEGREES, -1, 1);
            tank.speed = 1;
        }

        // Scale speed by energy and urgency
        if (isLowEnergy) {
            const urgency = clamp(forceMagnitude / (mem.avgForceMagnitude + 1), 0.2, 1);
            tank.speed *= urgency;
        }

        // Cap speed if near wall
        if (wallDist < 25 && tank.speed > 0) tank.speed = clamp(tank.speed, -1, 0.3);
    }

    // --- 5. AIMING & FIRING ---
    if (target) {
        // Predictive Aiming (Advanced)
        let tx = target.x;
        let ty = target.y;
        
        if (mem.targetHistory.length >= 2) {
            const h1 = mem.targetHistory[mem.targetHistory.length - 1];
            const h2 = mem.targetHistory[mem.targetHistory.length - 2];
            const dt = h1.iteration - h2.iteration;
            if (dt > 0) {
                const vx = (h1.x - h2.x) / dt;
                const vy = (h1.y - h2.y) / dt;
                
                // Iteratively solve for impact time
                let impactTime = target.distance / MISSILE_SPEED;
                for (let i = 0; i < 4; i++) {
                    tx = target.x + vx * impactTime;
                    ty = target.y + vy * impactTime;
                    // Clamp predicted position to arena bounds
                    tx = clamp(tx, MIN_X + target.size, MAX_X - target.size);
                    ty = clamp(ty, MIN_Y + target.size, MAX_Y - target.size);
                    impactTime = getDistance(tank.x, tank.y, tx, ty) / MISSILE_SPEED;
                }
            }
        }

        const angleToPredicted = getAngle(tank.x, tank.y, tx, ty);
        const gunWorldAngle = tank.bodyAim + tank.gunAim;
        const gunError = normalizeAngle(angleToPredicted - gunWorldAngle);
        
        tank.gunTurn = clamp(gunError / MAX_GUN_TURN_DEGREES, -1, 1);
        
        // Counter-steer gun to maintain lock while body turns
        tank.gunTurn -= (tank.bodyTurn * MAX_BODY_TURN_DEGREES) / MAX_GUN_TURN_DEGREES;

        // Firing logic
        const aimThreshold = 10 - 8 * Math.sqrt(target.distance / MAX_DISTANCE);
        if (Math.abs(gunError) < aimThreshold && tank.gunHeat === 0) {
            // Adjust fire power based on distance and energy
            let power = 25; 
            if (target.distance < 120) power = 45;
            if (target.distance > 280) power = 15;
            
            // Conserve energy if low
            if (isLowEnergy) power *= 0.7;
            
            // Suppressive fire if target is regenerating or vulnerable
            const isRegenerating = target.speed === 0;
            if (isRegenerating && tank.energy > target.energy) {
                power = Math.max(power, 10);
            }

            // Only fire if we can afford it and have a reasonable shot
            const cost = power / tank.energy;
            const enemyCost = (power * MISSILE_ENERGY_MULTIPLIER) / target.energy;
            if (cost < enemyCost || tank.energy > 500) {
                tank.fire(power);
            }
        }
        tank.message = (tank.speed === 0 ? "⚡ " : "") + "Targeting " + target.name;
        mem.scanTimer = 0;
    } else {
        // Search mode
        tank.gunTurn = 1;
        mem.scanTimer++;
        if (mem.scanTimer > 15) {
            tank.radarTurn = 1;
        }
        tank.message = "Searching...";
    }

    // --- 6. VISUALS ---
    tank.indicator = {
        color: target ? "#FF0000" : "#00FF00",
        intensity: clamp(tank.energy / MAX_TANK_ENERGY, 0.1, 1)
    };

    return tank;
}
