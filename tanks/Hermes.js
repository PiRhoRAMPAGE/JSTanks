/**
 * Hermes Tank - The Swift Messenger of Destruction
 */
function main(tank, arena) {
    const memory = tank.retained;
    if (tank.iteration === 0) {
        memory.state = "INITIALIZING";
        memory.target = null;
        memory.powerups = [];
        memory.lastTargetSeen = 0;
        memory.preferredDistance = 150;
        tank.color = "#00FFFF";
        tank.fillColor = "#000033";
    }
    tank.detectedPowerups.forEach(p => {
        const existing = memory.powerups.find(ep => ep.x === p.x && ep.y === p.y);
        if (!existing) memory.powerups.push(p);
        else { existing.duration = p.duration; existing.amount = p.amount; }
    });
    memory.powerups = memory.powerups.filter(p => {
        p.duration--;
        p.distance = tank.distanceTo(p.x, p.y);
        return p.duration > 0 && !(p.distance < tank.size * 2);
    });
    const targets = tank.detectedTanks.sort((a, b) => (a.energy/1000 + a.distance/400) - (b.energy/1000 + b.distance/400));
    if (targets.length > 0) {
        memory.target = targets[0];
        memory.lastTargetSeen = tank.iteration;
    } else if (tank.iteration - memory.lastTargetSeen > 100) {
        memory.target = null;
    }
    const energyRatio = tank.energy / 1000;
    const hasThreats = tank.detectedMissiles.length > 0;
    if (hasThreats) memory.state = "EVADE";
    else if (energyRatio < 0.3 && memory.powerups.some(p => p.type === "energy")) memory.state = "SCAVENGE";
    else if (memory.target) memory.state = "ENGAGE";
    else memory.state = "SEARCH";
    tank.message = "[HERMES] " + memory.state;
    let forceX = 0, forceY = 0;
    const applyForce = (angleDeg, magnitude) => {
        const rad = angleDeg * (Math.PI / 180);
        forceX += Math.cos(rad) * magnitude;
        forceY += Math.sin(rad) * magnitude;
    };
    const wallDist = arena.nearestWallDistance(tank.x, tank.y);
    const wallAngle = arena.nearestWallAngle(tank.x, tank.y);
    if (wallDist < 60) applyForce(wallAngle + 180, 500 / Math.max(1, wallDist));
    const distFromCenter = Math.sqrt(tank.x**2 + tank.y**2);
    if (distFromCenter > 150) applyForce(Math.atan2(-tank.y, -tank.x) * (180 / Math.PI), (distFromCenter - 150) / 2);
    tank.detectedMissiles.forEach(m => {
        const dist = tank.distanceTo(m.x, m.y);
        if (dist < 150) {
            const angleToM = tank.angleTo(m.x, m.y);
            const relAngle = (angleToM - m.aim + 360) % 360;
            applyForce(m.aim + (relAngle > 180 ? 90 : -90), 1000 / Math.max(1, dist));
        }
    });
    if (memory.target) {
        const angleToT = tank.angleTo(memory.target.x, memory.target.y);
        const dist = tank.distanceTo(memory.target.x, memory.target.y);
        if (memory.state === "ENGAGE") applyForce(angleToT + (dist > memory.preferredDistance ? 45 : 135), 50);
    }
    if (memory.state === "SCAVENGE") {
        const eP = memory.powerups.filter(p => p.type === "energy").sort((a, b) => a.distance - b.distance)[0];
        if (eP) applyForce(tank.angleTo(eP.x, eP.y), 100);
    }
    if (Math.abs(forceX) > 0.01 || Math.abs(forceY) > 0.01) {
        const desiredA = Math.atan2(forceY, forceX) * (180 / Math.PI);
        const diff = (desiredA - tank.bodyAim + 540) % 360 - 180;
        tank.bodyTurn = Math.max(-1, Math.min(1, diff / 10));
        tank.speed = Math.sqrt(forceX**2 + forceY**2) > 5 ? 1 : 0.2;
    } else { tank.speed = 0; tank.bodyTurn = 0; }
    if (memory.target) {
        let pX = memory.target.x, pY = memory.target.y;
        const tVX = Math.cos(memory.target.bodyAim * Math.PI / 180) * memory.target.actualSpeed;
        const tVY = Math.sin(memory.target.bodyAim * Math.PI / 180) * memory.target.actualSpeed;
        for (let i = 0; i < 3; i++) {
            const d = Math.sqrt((pX - tank.x)**2 + (pY - tank.y)**2);
            const l = d / 4 + Math.abs((Math.atan2(pY - tank.y, pX - tank.x)*180/Math.PI - (tank.bodyAim+tank.gunAim+360)%360 + 540)%360-180)/15;
            pX = memory.target.x + tVX * l; pY = memory.target.y + tVY * l;
        }
        const fA = Math.atan2(pY - tank.y, pX - tank.x) * 180 / Math.PI;
        const gD = (fA - (tank.bodyAim + tank.gunAim + 360) % 360 + 540) % 360 - 180;
        tank.gunTurn = Math.max(-1, Math.min(1, gD / 15));
        if (Math.abs(gD) < 3 && tank.energy > 50) tank.fire(Math.min(50, 20 + tank.distanceTo(pX, pY) / 10));
    } else tank.gunTurn = 1;
    if (memory.target) {
        const rD = (tank.angleTo(memory.target.x, memory.target.y) - (tank.bodyAim + tank.gunAim + tank.radarAim + 360) % 360 + 540) % 360 - 180;
        tank.radarTurn = Math.max(-1, Math.min(1, rD / 10)) || 1;
    } else tank.radarTurn = 1;
    return tank;
}
