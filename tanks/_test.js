function main(tank, arena) {
    const mem = tank.retained;
    const dtc = {
        tanks: tank.detectedTanks,
        missiles: tank.detectedMissiles,
        powerups: tank.detectedPowerups,
    }
    const my = tank;
    my.vx = my.x - (mem.x || 0);
    my.vy = my.y - (mem.y || 0);
    my.vel = Math.abs(my.vx) + Math.abs(my.vy);
    
}