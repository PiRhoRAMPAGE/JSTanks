/*
 * This is an example tank made in order to help reduce the learning curve.
 * This tank is not intended to "win" battles, but to serve as an introduction
 * to making your first tank.
 */
function main(tank, arena) {
    // --- 1. INITIALIZATION ---
    // We set our colors and memory once at the very start.
    if (!tank.retained.initialized) {
        tank.color = "#3498db";      // Light Blue Outline
        tank.fillColor = "#0000aa";  // Dark Blue Body
        tank.retained.initialized = true; 
    }

    // --- 2. SENSING THE SURROUNDINGS ---
    // Look for the nearest enemy, powerup, and wall.
    const target = tank.detectedTanks.sort((a, b) => b.distance < a.distance)[0]; // Sort by distance
    const powerup = tank.detectedPowerups.sort((a, b) => b.distance < a.distance)[0]; // Sort the same
    const missile = tank.detectedMissiles.sort((a, b) => b.distance < a.distance)[0]; // Also sort by distance
    const wallDist = arena.nearestWallDistance(tank.x, tank.y); // Find the distance to the nearest wall

    // --- 3. AIMING & FIRING ---
    // If an enemy is visible, try to shoot them!
    if (target) {
        tank.message = "Engaging " + target.name + "!";
        let angleToEnemy = tank.angleTo(target.x, target.y); // Get the angle to the target.
        const gunWorldAngle = tank.bodyAim + tank.gunAim; // Calculate gun aim relative to body.
        let gunError = normalizeAngle(angleToEnemy - gunWorldAngle); // Adjust for target position.
        tank.gunTurn = clamp(gunError / MAX_GUN_TURN_DEGREES, -1, 1); // Turn the gun.
        if (Math.abs(gunError) < 1) tank.fire(10); // Only fire if our aim is good enough.
    } 
    // If no enemy is visible, spin the gun to search for one.
    else {
        tank.gunTurn = 1; // Turn the gun clockwise
    }

    // --- 4. MOVEMENT & WALL AVOIDANCE ---
    // Rule #1: Don't hit walls (it costs energy based on speed!).
    if (wallDist < 80) {
        tank.message = "Avoiding Wall!";
        let wallAngle = arena.nearestWallAngle(tank.x, tank.y); // Get the angle to the nearest wall,
        let escapeAngle = normalizeAngle(wallAngle + 180); // Calculate the angle away from the wall,
        let desiredTurn = normalizeAngle(escapeAngle - tank.bodyAim); // Calculate how much we need to turn.        
        tank.bodyTurn = clamp(desiredTurn / MAX_BODY_TURN_DEGREES, -1, 1); // Turn away from the wall
        tank.speed = 0.4; // Slow down for the turn
    } 
    // Rule #2: Don't get hit by missiles.
    else if (missile) {
        tank.message = "Evading Missile!";
        let missileAngle = missile.angleTo; // Get the angle to the missile.
        let evasionAngle = normalizeAngle(missileAngle + 90) // Calculate the evasion direction.
        let desiredTurn = normalizeAngle(evasionAngle - tank.bodyAim); // Calculate how much we need to turn.
        tank.bodyTurn = clamp(desiredTurn / MAX_BODY_TURN_DEGREES, -1, 1); // Turn away from missile.
        tank.speed = 1; // Move as quickly as possible!
    } 
    // Rule #3: If we see a powerup, go get it!
    else if (powerup) {
        tank.message = "Seeking " + powerup.type + "!";
        let angleToPowerup = tank.angleTo(powerup.x, powerup.y); // Get the angle to the power up.
        let desiredTurn = normalizeAngle(angleToPowerup - tank.bodyAim); // Calculate how much we need to turn.
        tank.bodyTurn = clamp(desiredTurn / MAX_BODY_TURN_DEGREES, -1, 1); // Turn toward power up.
        tank.speed = 1; // Full speed ahead!
    } 
    // Rule #4: Otherwise, just cruise at a steady pace.
    else {
        if (!target) tank.message = "Patrolling...";
        tank.speed = 0.6; // Reduce speed to conserve energy
        let weaveAmount = 0.5 * Math.sin(tank.iteration / 5); // A weaving pattern makes us harder to hit
        tank.bodyTurn = weaveAmount; // Turn the tank to weave 
    }

    // --- 5. VISUAL FEEDBACK ---
    // Change the light intensity based on our health.
    tank.indicator = {
        color: "#FFFF00", // Set the indicator color to yellow
        intensity: clamp(tank.energy / MAX_TANK_ENERGY, 0, 1) // Scale brighness with energy.
    };

    return tank; // Always return the modified tank!
}