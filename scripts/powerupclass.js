const P_ARMOR = 0;
const P_ENERGY = 1;
const P_REPAIR = 2;
const P_SPEED = 3;
const P_SATLINK = 4;
const P_GUNCOOL = 5;
const P_FIREPOWER = 6;
const P_AIRSTRIKE = 7;
const P_SMART = 8;

function spawnPowerup(powerupType, amount, x, y) {
    if (arena.powerups.length > 0) return;
    const options = [ 
        // Adjust the weights to adjust probability of selection
        { type: "armor",            weight: 1.0 }, // Energy powerups
        { type: "energy",           weight: 1.0 },
        { type: "repair",           weight: 1.0 },
        { type: "speed",            weight: 1.0 }, // Attribute powerups
        { type: "satlink",          weight: 1.0 },
        { type: "guncool",          weight: 1.0 }, // Weapon powerups
        { type: "firepower",        weight: 1.0 }, 
        { type: "airstrike",        weight: 1.0 },
        { type: "smart missiles",   weight: 1.0 }
    ];
    let selectedPowerup;
    if (typeof powerupType === "number" && options[powerupType]) {
        selectedPowerup = options[powerupType];
    } 
    else {
        const totalWeight = options.reduce((sum, opt) => sum + opt.weight, 0);
        let random = Math.random() * totalWeight;
        for (const opt of options) {
            if (random < opt.weight) {
                selectedPowerup = opt;
                break;
            }
            random -= opt.weight;
        }
    }
    const powerupAmount = amount || Math.max(MIN_POWERUP_AMOUNT, MAX_POWERUP_AMOUNT * Math.random());
    let powerup = new PowerUp(selectedPowerup.type, powerupAmount, x, y);    
    powerupsSpawned++;
    arena.powerups.push(powerup);
}

class PowerUp {
    constructor(type, amount, x, y) {
        this.type = type;
        this.amount = amount;
        this.state = "active";
        this.size = TANK_SIZE;
        this.duration = POWERUP_PICKUP_DURATION;
        const margin = this.size * 3;
        this.x = x || (-ARENA_WIDTH / 2 + margin) + (Math.random() * ARENA_WIDTH - margin * 2);
        this.y = y || (-ARENA_HEIGHT / 2 + margin) + (Math.random() * ARENA_HEIGHT - margin *  2);
        if (this.x < -ARENA_WIDTH / 2 + margin) {
            this.x = -ARENA_WIDTH / 2 + margin;
        }
        if (this.x > ARENA_WIDTH / 2 - margin) {
            this.x = ARENA_WIDTH / 2 - margin;
        }
        if (this.y < -ARENA_HEIGHT / 2 + margin) {
            this.y = -ARENA_HEIGHT / 2 + margin;
        }
        if (this.y > ARENA_HEIGHT / 2 - margin) {
            this.y = ARENA_HEIGHT / 2 - margin;
        }
        if (type === "armor") {
            this.color = "#ffffff";
            this.symbol = "🛡️";
        }
        if (type === "energy") {
            this.color = "#00ff00";
            this.symbol = "🔋";
        }
        if (type === "speed") {
            this.color = "#ffd500";
            this.symbol = "⚡️";
        }
        if (type === "satlink") {
            this.color = "#ff00ff";
            this.symbol = "📡";
        }
        if (type === "guncool") {
            this.color = "#6666ff";
            this.symbol = "❄️";
        }
        if (type === "firepower") {
            this.color = "#ff3200";
            this.symbol = "🔥";
        }
        if (type === "repair") {
            this.color = "#44ffff";
            this.symbol = "🧰";
        }
        if (type === "airstrike") {
            this.color = "#ffffff";
            this.symbol = "✈";
        }
        if (type === "smart missiles") {
            this.color = "#ff8888";
            this.symbol = "🧠";
        }
    }
    
    collect(tank) {
        if (this.state !== "active") return;
        if (this.type === "armor") {
            tank.powerup.amount = (this.type === tank.powerup?.type) ? tank.powerup.amount + this.amount : this.amount;
            tank.powerup.symbol = this.symbol;
            tank.powerup.color = tank.color;
            tank.powerup.rippleColor = tank.color;
            tank.powerup.type = this.type;
        }
        else if (this.type === "energy") {
            tank.energy += this.amount;
            tank.powerup.rippleColor = this.color;
        }
        else if (this.type === "airstrike") {
            tank.powerup.amount = (this.type === tank.powerup?.type) ? tank.powerup.amount + this.amount : this.amount;
            tank.powerup.symbol = this.symbol;
            tank.powerup.color = this.color;
            tank.powerup.rippleColor = this.color;
            arena.airplanes.push(new Airplane(tank, this.amount));
        }
        else {
            tank.powerup.amount = (this.type === tank.powerup?.type) ? tank.powerup.amount + this.amount : this.amount;
            tank.powerup.symbol = this.symbol;
            tank.powerup.color = this.color;
            tank.powerup.rippleColor = this.color;
            tank.powerup.type = this.type;
        }
        tank.powerupsCollected++;
        tank.message = this.type[0].toUpperCase() + this.type.substring(1);
        tank.showMessage = 50;
        this.state = "dead";
        playSound("collect");
    }

    update() {
        if (this.duration <= 0) this.state = "dead";
        if (this.state !== "active") return;
        this.duration--;
    }

    draw(ctx, arena) {
        if (this.duration <= 0) this.state = "dead";
        if (this.state !== "active") return;
        const opacity = (this.duration / POWERUP_PICKUP_DURATION) ** (1 / 5);
        ctx.save();
        ctx.translate(arena.width / 2, arena.height / 2);
        ctx.font = `${this.size * 2}px 'Press Start 2P'`;
        ctx.fillStyle = `rgba(0, 0, 0, ${opacity})`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(this.symbol, this.x, this.y - 2);
        ctx.restore();
    }
}
