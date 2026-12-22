function main(tank, arena) {
    const memory = tank.retained;
    const rad = Math.PI / 180;
    const wrap = a => (a % 360 + 540) % 360 - 180;
    const limit = (v, cap) => Math.max(-cap, Math.min(cap, v));
    const gun = tank.bodyAim + tank.gunAim;
    const enemy = tank.detectedTanks[0];
    // Speed pickups grant two decisions per game tick.
    memory.clock = (memory.clock || 0) + (tank.powerup.type === "speed" ? 0.5 : 1);
    const remaining = 10000 - memory.clock;

    if (!tank.iteration) {
        tank.color = "#00ffe1";
        tank.fillColor = "#112442";
        tank.treadColor = "#467499";
        tank.gunColor = "#eeff52";
        tank.radarColor = "#00ffe1";
        tank.victoryMessage = "Nano still online.";
        memory.side = 1;
    }

    // Radar reports throttle as speed. Measure displacement to include inertia.
    const velocity = ((tank.x - memory.x) * Math.cos(tank.bodyAim * rad)
        + (tank.y - memory.y) * Math.sin(tank.bodyAim * rad)) || 0;
    memory.x = tank.x;
    memory.y = tank.y;
    tank.radarArc = 1;
    if (!enemy) {
        tank.speed = 0;
        tank.radarTurn = 1;
        tank.gunTurn = limit(wrap(tank.angleTo(0, 0) - gun) / 15, 1);
        memory.last = null;
        return tank;
    }

    const previous = memory.last;
    const vx = previous ? enemy.x - previous.x : 0;
    const vy = previous ? enemy.y - previous.y : 0;
    memory.last = { x: enemy.x, y: enemy.y };
    const bearing = enemy.angleTo;
    const range = enemy.distance;
    const boosted = tank.powerup.type === "speed";

    // Keep a lateral escape route open. Score both orbit directions and
    // favor the current one until a wall or a charging enemy cuts it off.
    let heading = bearing;
    let bestCourse = -Infinity;
    const lookahead = boosted ? 76 : 46;
    // Leave extra room for the wider blast of a firepower pickup.
    if (tank.detectedMissiles.some(m => m.size > 2.5)) memory.dangerUntil = memory.clock + 150;
    const spacing = memory.clock < memory.dangerUntil ? 320 : 260;
    const desired = range < 50 ? 145 : 90 + limit((spacing - range) * 0.45, 39);
    for (const side of [memory.side, -memory.side]) {
        for (const offset of [90, 115, 65, 140, 40, 165, 15]) {
            const angle = bearing + side * offset;
            const x = tank.x + lookahead * Math.cos(angle * rad);
            const y = tank.y + lookahead * Math.sin(angle * rad);
            const margin = Math.min(arena.width / 2 - Math.abs(x), arena.height / 2 - Math.abs(y));
            const score = Math.min(35, margin) * 3 - Math.abs(offset - desired)
                - (side === memory.side ? 0 : 24);
            if (score > bestCourse) {
                bestCourse = score;
                heading = angle;
            }
        }
    }
    memory.side = Math.sign(heading - bearing);
    const reverse = Math.abs(wrap(heading - tank.bodyAim)) > 90;
    const turn = limit(wrap(heading - tank.bodyAim + (reverse ? 180 : 0)), 10);
    // A single coasting tick recovers four ticks of full throttle.
    const reserve = 1000 - tank.energy;
    const rechargeWindow = remaining < reserve + 120;
    const recovering = tank.energy < 999 && (range > 145 || enemy.gunHeat > 110 || rechargeWindow);
    const throttle = remaining < 50 || recovering || tank.iteration % 5 === 0
        ? 0 : reverse ? -1 : 1;

    // Score escape paths against the swept line of each incoming missile.
    // Missiles move before tanks, so the first segment cannot be dodged.
    const threats = [];
    for (const m of tank.detectedMissiles) {
        const c = Math.cos(m.aim * rad), s = Math.sin(m.aim * rad);
        const dx = tank.x - m.x, dy = tank.y - m.y;
        const along = dx * c + dy * s;
        const across = dy * c - dx * s;
        const radius = tank.size + 2 * m.size;
        // Spent missiles only scratch the armor. Recharging offsets that damage.
        if (m.energy <= Math.max(1, (along - radius) / 10)) continue;
        if (along > 0 && along < 155 && Math.abs(across) < radius + along * 0.32) {
            threats.push({ c, s, along, across, radius, energy: m.energy });
        }
    }
    if (threats.length) {
        let best = Infinity;
        const horizon = Math.min(15, Math.max(0, remaining - 1));
        const steeringOptions = new Set([turn, -10, 0, 10]);
        for (const speed of [0, 1, -1]) {
            for (const burst of (speed ? [2, 5, horizon] : [0])) {
                for (const steer of steeringOptions) {
                    let cost = burst * 0.1 + (speed !== throttle ? 2 : 0) + Math.abs(steer - turn) / 20;
                    let x = 0, y = 0, v = velocity;
                    for (let i = 1; i <= horizon; i++) {
                        v += limit((i <= burst ? speed * (boosted ? 4.8 : 2.4) : 0) - v, 0.48);
                        const angle = (tank.bodyAim + steer * i) * rad;
                        x += v * Math.cos(angle);
                        y += v * Math.sin(angle);
                        if (!arena.contains(tank.x + x, tank.y + y, tank.size + 1)) cost += 100;
                        for (const m of threats) {
                            const gap = Math.max(0, Math.abs(m.along + x * m.c + y * m.s - 10 * i - 5) - 5);
                            const lateral = m.across + y * m.c - x * m.s;
                            const clearance = Math.sqrt(gap * gap + lateral * lateral) - m.radius;
                            if (clearance < 2) cost += (2 - clearance) * m.energy;
                        }
                        if (cost >= best) break;
                    }
                    if (cost < best) {
                        best = cost;
                        tank.speed = speed;
                        tank.bodyTurn = steer / 10;
                    }
                }
            }
        }
    } else {
        tank.speed = throttle;
        tank.bodyTurn = turn / 10;
    }

    // Lead the target and compensate both rotating mounts for hull motion.
    const lead = Math.max(0, range / 10 - 1);
    const aim = tank.angleTo(enemy.x + vx * lead, enemy.y + vy * lead);
    const hullStep = tank.bodyTurn * 10;
    tank.gunTurn = limit(wrap(aim - gun - hullStep) / 15, 1);
    tank.radarTurn = limit(wrap(bearing - gun - tank.radarAim - hullStep - tank.gunTurn * 15) / 45, 1);
    const error = Math.abs(wrap(aim - gun)) * rad * range;
    // At the bell, put a missile on target with enough time to recharge
    // the launch cost while it travels. Force a dodge or a late hit.
    const flight = range / 10;
    const canFinish = enemy.energy < 180;
    const inRange = range < 85 || (range < 100 && enemy.speed === 0);
    const canSpend = tank.energy > 850 || range < 65 || canFinish;
    if (!tank.gunHeat && !memory.finalShot && range > 110 &&
        remaining <= flight + 4 && remaining >= flight - 1 && error < 8 &&
        tank.energy >= 997 && !threats.length) {
        tank.fire(Math.floor(remaining - 5));
        memory.finalShot = true;
    } else if (!tank.gunHeat && remaining > 260 && !rechargeWindow && canSpend &&
        (inRange || canFinish || tank.powerup.type === "firepower") && error < 7) {
        tank.fire(50);
    }
    return tank;
}
