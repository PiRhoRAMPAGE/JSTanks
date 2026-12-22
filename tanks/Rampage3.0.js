let rampDraw = {
    average: false,
    best: false,
    parentA: false,
    parentB: false,
    child: false,
    bgColor: "#00000077",
};

function main(tank, arena) {
    // --- 1. INITIALIZATION ---
    // 1.1 Initialize variables and constants
    const HOF_SIZE = 100;
    const TRAINING_ENABLED = true && arena.animate;
    const FITNESS_REQUIREMENT = 0.25;
    const DIVERSITY_REQUIREMENT = 0.15;
    const WIN_PERCENTAGE_REQUIREMENT = 0.90;
    const RANDOM_CULL_PROBABILITY = 0.0001;
    const memory = tank.retained;
    let messageOverride = false;
    let forceX = 0, forceY = 0;
    const target = tank.detectedTanks.sort((a, b) => {
        a.priority = (1 - a.distance / MAX_DISTANCE) * (1 - a.energy / MAX_TANK_ENERGY);
        b.priority = (1 - b.distance / MAX_DISTANCE) * (1 - b.energy / MAX_TANK_ENERGY);
        return b.priority - a.priority;
    })[0];
    if (target) memory.target = target;

    // 1.2 Imitialize memory
    if (tank.iteration === 0) {
        memory.idealTargetDistance = MAX_DISTANCE / 2;
        memory.powerupsSeen = 0;
        memory.powerupsCollected = 0;
        memory.powerupsCollectedByTarget = 0;
        memory.powerups = [];
        memory.targetHistory = [];
        memory.timeTillRadarSweep = 0;
        memory.lastForceMagnitude = 0;
        memory.avgForceMagnitude = 0;
        memory.avgForceX = 0;
        memory.avgForceY = 0;
        memory.lastPositionFitness = 0.5;
        memory.ttlPositionFitness = 0.5;
        memory.avgPositionFitness = 0.5;
        memory.slidingPositionFitness = 0.5;
        memory.positionPerformance = 1;
        memory.targetEnergyCumulative = MAX_TANK_ENERGY;
        memory.tankEnergyCumulative = MAX_TANK_ENERGY;
        memory.wallCollisionDamage = 0;
        memory.wallDangerCumulative = 0;
        memory.missileCollisionDamage = 0;
        memory.missileDangerCumulative = 0;
        memory.energyRatio = 0.5;
        memory.energyFitness = 0.5
        memory.energySavings = 0;
        memory.targetEnergySavings = 0;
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
        const initialTrajectory = t.bodyAim || t.aim;
        const history = tank.retained.targetHistory;
        const recentStates = history.slice(-7);
        const weightSum = (recentStates.length * (recentStates.length + 1)) / 2;
        let avgRotationRate = 0;
        let avgSpeed = 0;
        let isContinuous = true;
        recentStates.slice(1).forEach((state, i) => {
            const weight = i;
            const prev = recentStates[i];            
            if (!isContinuous || prev.iteration !== state.iteration - 1) {
                isContinuous = false;
                return;
            }
            const stateAim = state.bodyAim || state.aim;
            const prevAim = prev.bodyAim || prev.aim;            
            avgRotationRate += normalizeAngle(stateAim - prevAim) * weight;
            avgSpeed += state.actualSpeed * weight;
        });
        avgRotationRate /= weightSum;
        avgSpeed /= weightSum;
        let currentRotation = initialTrajectory * RADIANS;
        const stepRotation = avgRotationRate * RADIANS;
        for (let i = 0; i < iterations; i++) {
            let vx = Math.cos(currentRotation) * avgSpeed;
            let vy = Math.sin(currentRotation) * avgSpeed;            
            const nextX = predicted.x + vx;
            const nextY = predicted.y + vy;
            if (t.bodyAim) {
                vx = (nextX - tank.size < MIN_X || nextX + tank.size > MAX_X) ? 0 : vx;
                vy = (nextY - tank.size < MIN_Y || nextY + tank.size > MAX_Y) ? 0 : vy;
            }
            predicted.x += vx;
            predicted.y += vy;
            currentRotation += stepRotation;
        }
        predicted.angleTo = tank.angleTo(predicted.x, predicted.y);
        predicted.distance = tank.distanceTo(predicted.x, predicted.y);
        predicted.energy -= Math.abs(avgSpeed) * iterations * MOVEMENT_COST_MULTIPLIER;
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
    // 2.5 Calculates the fitness of the current position of the tank
    const getPositionFitness = (t, e, p, m) => {
        if (!t) t = tank;
        if (!e) e = memory.target || tank.detectedTanks[0];
        if (!p) p = memory.powerups || tank.detectedPowerups;
        if (!m) m = incomingMissiles || tank.detectedMissiles;
        let score = 0;
        let considerations = 0;
        if (p?.length > 0) {
            p.forEach(_p => {
                const myDistToP = getDistance(t.x, t.y, _p.x, _p.y);
                const enemyDistToP = (e) ? getDistance(e.x, e.y, _p.x, _p.y) : MAX_DISTANCE / 2;
                const advantage = ((enemyDistToP - myDistToP) / MAX_DISTANCE) ** 2;
                score += advantage * weights.powerups * (_p.amount / MAX_POWERUP_AMOUNT);
                considerations++;
            });
        }
        const wallDist = arena.nearestWallDistance(t.x, t.y);
        if (wallDist < ARENA_WIDTH / 4) {
            score -= (1 - wallDist / (ARENA_WIDTH / 4)) ** 2 * weights.walls;
            considerations++;
        }
        if (e?.x && e?.y && e.distance < memory.idealTargetDistance) {
            const distToEnemy = getDistance(t.x, t.y, e.x, e.y);
            score -= (1 - distToEnemy / memory.idealTargetDistance) * weights.targets;
            considerations++;
        }
        if (m?.length > 0) {
            m.forEach(_m => {
                const dx = tank.x - _m.x;
                const dy = tank.y - _m.y;
                const mvx = Math.cos(_m.aim * RADIANS) * MISSILE_SPEED;
                const mvy = Math.sin(_m.aim * RADIANS) * MISSILE_SPEED;
                const dotProduct = (dx * mvx + dy * mvy) / (MISSILE_SPEED * MISSILE_SPEED);                
                if (dotProduct > 0) {
                    const cpaX = _m.x + mvx * dotProduct;
                    const cpaY = _m.y + mvy * dotProduct;
                    const distAtCpa = getDistance(tank.x, tank.y, cpaX, cpaY);
                    const safetyBuffer = tank.size * 5;
                    if (distAtCpa < safetyBuffer) {
                        score -= (1 - distAtCpa / safetyBuffer) ** 2 * weights.missiles;
                    }
                }
                considerations++;
            });
        }
        const fitness = (considerations > 0) ? (1 + score / (weights.walls + weights.targets + weights.missiles + weights.powerups)) / 2 : 0.5;
        return fitness;
    }
    // 2.6 Calculates a similarity score using normalized ratios
    const getWeightSimilarity = (child, popAvg) => {
        if (!popAvg) popAvg = getAverageWeights();
        let dotProduct = 0, magA = 0, magB = 0;
        const keys = Object.keys(child);
        keys.forEach(key => {
            const normA = child[key] / WEIGHT_MULTIPLIERS[key];
            const normB = popAvg[key] / WEIGHT_MULTIPLIERS[key];
            const a = Math.log1p(normA);
            const b = Math.log1p(normB);
            dotProduct += a * b;
            magA += a * a;
            magB += b * b;
        });
        const magnitude = Math.sqrt(magA) * Math.sqrt(magB);
        if (magnitude === 0) return 1; 
        const cosineSimilarity = dotProduct / magnitude;
        return cosineSimilarity;
    };
    // 2.7 Calculates average weights 
    const getAverageWeights = () => {
        const totals = {};
        memory.stored.hof.forEach(child => {
            const weights = child.weights;
            for (const [key, value] of Object.entries(weights)) {
                totals[key] = (totals[key] || 0) + value;
            }
        });
        const averages = {};
        for (const [key, total] of Object.entries(totals)) {
            averages[key] = total / memory.stored.hof.length;
        }
        return averages;
    };
    // 2.8 Calculates stats and updates hof
    const updateHOF = () => {
        if (memory.stored.hof.length === 0) return;
        const store = memory.stored;
        store.hof.sort((a, b) => b.trueFitness - a.trueFitness);        
        store.bestWinPercentage = store.best.wins / store.best.matches;
        store.bestArchetype = getArchetype(store.best);
        let matchRecordBroke, winRecordBroke, recordsBroke;
        let archetypes = [];
        store.hof.forEach(child => {
            child.archetype = JSON.stringify(getArchetype(child));
            const isDuplicate = archetypes.includes(child.archetype);
            if (!isDuplicate) archetypes.push(child.archetype);
            if (child.wins > child.matches) child.wins = child.matches;
            const currentWinPercentage = clamp(child.wins / child.matches, 0, 1);
            child.winPercentage = currentWinPercentage;
            child.confidence = child.matches / store.highestMatches;
            child.trueFitness = child.winPercentage * child.confidence;
            matchRecordBroke = child.matches > store.best.matches;
            winRecordBroke = currentWinPercentage >= store.bestWinPercentage;
            if (matchRecordBroke && winRecordBroke) {
                const existingKeeper = memory.stored.keepers.find(k => k.generation === child.generation);
                if (existingKeeper) {
                    Object.assign(existingKeeper, child);
                    existingKeeper.updates = (existingKeeper.updates || 0) + 1;
                } 
                else {
                    memory.stored.keepers.push({ ...child, updates: 0 });
                }
                memory.stored.hof.push(store.best);
                store.best = { ...child };
                recordsBroke = true;
            }
            store.archetypeBests = cullByArchetype(memory.stored.hof, 1);
        });
        if (recordsBroke) {
            store.bestUpdated = store.matches;
            store.bestGeneration = store.matches;
            store.bestChangePercentage = 1 - getWeightSimilarity(store.best.weights, DEFAULT_BEST.weights);
            store.pressure = 0;
        } 
        store.hof = store.hof.filter(child => {
            if (isNaN(child.fitness)) {
                child.fitness = FITNESS_REQUIREMENT * (0.9 + 0.2 * child.trueFitness);
            }
            return child.natches < 10 || (
                child.diversity > DIVERSITY_REQUIREMENT &&
                child.winPercentage > WIN_PERCENTAGE_REQUIREMENT / 2 &&
                child.fitness > 0.01
            )
        });
        store.archetypeCount = archetypes.length;
        const totalConfidence = store.hof.reduce((acc, child) => acc + child.confidence, 0);
        store.avgConfidence = totalConfidence / store.hof.length;
        const totalDiversity = store.hof.reduce((acc, child) => acc + 1 - getWeightSimilarity(child.weights), 0);
        store.avgDiversity = totalDiversity / store.hof.length;
        const totalTrueFitness = store.hof.reduce((acc, child) => acc + child.trueFitness, 0);
        store.avgTrueFitness = totalTrueFitness / store.hof.length;
        const totalWinPercentages = store.hof.reduce((acc, child) => acc + child.winPercentage, 0);
        store.avgWinPercentage = totalWinPercentages / store.hof.length;
        const highestMatches = Math.max(store.best.matches, store.hof.reduce((acc, child) => Math.max(acc, child.matches), 1)) || 1;
        store.highestMatches = highestMatches;
        store.trueFitnessHi = store.hof[0].trueFitness;
        store.trueFitnessLow = store.hof[store.hof.length - 1].trueFitness;
        if (store.best.wins > store.best.matches) store.best.wins = store.best.matches;
        store.bestConfidence = store.best.confidence;
        store.bestTrueFitness = store.best.winPercentage * store.best.confidence;
        store.bestMatches = store.best.matches;
        store.breeding = store.hof.length >= HOF_SIZE;
        store.curPressurePercent = store.pressure / store.pressureLimit;
        store.curPopulation = store.hof.length;
        commitMemory(STORAGE_KEY, store);
    };
    // 2.9 Calculates contribion of an individual weight to strategy
    const getWeightContribution = (key, weights) => {
        let totalWeight = 0;
        const allKeys = Object.keys(weights);
        allKeys.forEach(key => {
            totalWeight += weights[key] / WEIGHT_MULTIPLIERS[key];
        });
        return (weights[key] / WEIGHT_MULTIPLIERS[key]) / totalWeight;
    }
    // 2.10 Gets the childs archetype label
    const getArchetype = (child) => {
        const keys = Object.keys(WEIGHT_MULTIPLIERS);
        const contributions = keys.map(key => ({
            key,
            weight: getWeightContribution(key, child.weights) 
        }));
        contributions.sort((a, b) => b.weight - a.weight);
        return Object.values(contributions).slice(0, 2).map(cur => cur = cur.key).join("_");
    };
    // 2.11 Keeps only the best of each archetype
    const cullByArchetype = (population, numToKeep = 1) => {
        const sorted = [...population].sort((a, b) => b.trueFitness - a.trueFitness);    
        const keepList = [];
        const archetypeCounts = new Map();
        sorted.forEach(child => {
            const signature = getArchetype(child);
            const currentCount = archetypeCounts.get(signature) || 0;
            if (currentCount < numToKeep) {
                keepList.push(child);
                archetypeCounts.set(signature, currentCount + 1);
            }
        });
        return keepList.sort((a, b) => b.trueFitness - a.trueFitness);
    };
    // 2.12 Handles persistent data storage
    const commitMemory = (key, value) => { localStorage.setItem(`tank_${encodeURIComponent(tank.name)}_${encodeURIComponent(key)}`, JSON.stringify(value, null, 2)) };
    const forgetMemory = (key) => { localStorage.removeItem(`tank_${encodeURIComponent(tank.name)}_${encodeURIComponent(key)}`) };
    const getMemory = (key) => {
        const value = localStorage.getItem(`tank_${encodeURIComponent(tank.name)}_${encodeURIComponent(key)}`);
        return (value) ? JSON.parse(value) : undefined;
    };
    // --- LOAD AND MUTATE DNA ---
    const WEIGHT_MULTIPLIERS = {
        walls: 50000,
        missiles: 50000,
        powerups: 50000,
        targets: 50000,
        energyGoalMultiplier: 10,
        missileSafetyBuffer: 10,
        wallSafetyBuffer: 10,
        targetSafetyBuffer: 10,
        riskMultiplier: 1,
        rewardMultiplier: 1,
        jitterIntensity: 100,
        aimThreshold: 20,
        firePower: 5        
    };
    const PRE_TRAINED_WEIGHTS = {
        walls: 20000,
        missiles: 10000,
        powerups: 5000,
        targets: 1000,
        energyGoalMultiplier: 3,
        missileSafetyBuffer: 2.5,
        wallSafetyBuffer: 3,
        targetSafetyBuffer: 3,
        riskMultiplier: 1,
        rewardMultiplier: 1,
        jitterIntensity: 0,
        aimThreshold: 10,
        firePower: 5
    };
    const DEFAULT_BEST = { "archetype": "walls_aimThreshold", "weights": { "walls": 79508.46603973345, "missiles": 42923.981317633734, "powerups": 23751.4746436705, "targets": 21737.474328241893, "energyGoalMultiplier": 2.8115478549713164, "missileSafetyBuffer": 1.7197684111651477, "wallSafetyBuffer": 3.832196135563971, "targetSafetyBuffer": 8.857520751792963, "riskMultiplier": 0.7846678035158857, "rewardMultiplier": 0.02685985497506429, "jitterIntensity": 22.00990475261203, "aimThreshold": 26.80091789404551, "firePower": 1.7536038520149404 }, "fitness": 0.5443146429025374, "matches": 100, "generation": 1, "diversity": 0.5, "wins": 99, "winPercentage": 0.99, "trueFitness": 0.99, "trueConfidence": 1 };
    const DEFAULT_HOF = [ DEFAULT_BEST ];

    const DEFAULT_STORE = {
        hof: DEFAULT_HOF,
        best: DEFAULT_BEST,
        keepers: [ DEFAULT_BEST ],
        avgDiversity: 0,
        avgTrueFitness: 0,
        avgWinPercentage: 0,
        bestChangePercentage: 0,
        bestTrueFitness: DEFAULT_BEST.trueFitness,
        bestTrueConfidence: DEFAULT_BEST.confidence,
        bestMatches: DEFAULT_BEST.matches,
        bestGeneration: DEFAULT_BEST.generation,
        bestWinPercentage: DEFAULT_BEST.winPercentage,
        bestUpdated: 0,
        breeding: false,
        curPressurePercent: 0,
        curPopulation: 1,
        curMatch: 1,
        generation: 1,
        pressure: 0,
        pressureLimit: 1000,
        culls: {
            archetypes: { count: 0, lastMatch: 0, lastPercent: 0 },
            diversity: { count: 0, lastMatch: 0, lastPercent: 0 },
            performance: { count: 0, lastMatch: 0, lastPercent: 0 },
            random: { count: 0, lastMatch: 0, lastPercent: 0 },
            pressure: { count: 0, lastMatch: 0, lastPercent: 0 },
        },
        lastGeneration: 0,
        highestMatches: DEFAULT_BEST.matches
    };

    const STORAGE_KEY = `stored`;
    if (tank.iteration === 0) {
        memory.stored = getMemory(STORAGE_KEY) || DEFAULT_STORE;
        const hof = memory.stored.hof || [];
        const pressure = memory.stored.pressure || 0;
        if (hof.length < HOF_SIZE) {
            memory.breeding = false;
            memory.weights = {
                walls: Math.random() * WEIGHT_MULTIPLIERS.walls,
                missiles: Math.random() * WEIGHT_MULTIPLIERS.missiles,
                powerups: Math.random() * WEIGHT_MULTIPLIERS.powerups,
                targets: Math.random() * WEIGHT_MULTIPLIERS.targets,
                energyGoalMultiplier: Math.random() * WEIGHT_MULTIPLIERS.energyGoalMultiplier,
                missileSafetyBuffer: 1 + Math.random() * (WEIGHT_MULTIPLIERS.missileSafetyBuffer - 1),
                wallSafetyBuffer: 1 + Math.random() * (WEIGHT_MULTIPLIERS.wallSafetyBuffer - 1),
                targetSafetyBuffer: 1 + Math.random() * (WEIGHT_MULTIPLIERS.targetSafetyBuffer - 1),
                riskMultiplier: Math.random() * WEIGHT_MULTIPLIERS.riskMultiplier,
                rewardMultiplier: Math.random() * WEIGHT_MULTIPLIERS.rewardMultiplier,
                jitterIntensity: Math.random() * WEIGHT_MULTIPLIERS.jitterIntensity,
                aimThreshold: Math.random() * WEIGHT_MULTIPLIERS.aimThreshold,
                firePower: Math.random() * WEIGHT_MULTIPLIERS.firePower
            };
        } 
        else {
            memory.breeding = true;
            memory.parentA = { ...memory.stored.best };
            let runningSum = 0;
            const matingOptions = hof.slice(1);
            let threshold = Math.random() * matingOptions.length;
            for (let i = 0; i < matingOptions.length; i++) {
                const mate = matingOptions[i];
                const attractiveness = (
                    0.40 * clamp((mate.winPercentage ?? 0), 0, 1) +
                    0.30 * clamp(1 / (mate.matches || 1), 0, 1) +
                    0.20 * clamp((mate.diversity ?? DIVERSITY_REQUIREMENT), 0, 1) +
                    0.10 // Ensure at least a small chance of selection
                );
                runningSum += attractiveness;
                if (runningSum >= threshold) {
                    memory.parentB = matingOptions[i];
                    break;
                }
            }
            if (!memory.parentB) {
                memory.parentB = matingOptions[~~(Math.random() * matingOptions.length)];
            }
            memory.weights = {};
            // cross over
            Object.keys(memory.parentA.weights).forEach(key => {
                const roll = Math.random();
                if (roll < 1 / 3) memory.weights[key] = memory.parentB.weights[key];
                else if (roll < 9 / 10) memory.weights[key] = memory.parentA.weights[key];
                else {
                    const winA = memory.parentA.winPercentage ** 2;
                    const winB = memory.parentB.winPercentage ** 2;
                    const contribA = winA / (winA + winB);
                    const contribB = winB / (winA + winB);
                    memory.weights[key] = (
                        memory.parentA.weights[key] * contribA + 
                        memory.parentB.weights[key] * contribB
                    );
                }
            });
            const allKeys = Object.keys(WEIGHT_MULTIPLIERS);
            allKeys.forEach((key, curIndex) => {
                if (Math.random() > 0.99) {
                    if (curIndex > 0) {
                        const prevKey = allKeys[curIndex - 1];
                        const curWeight = memory.weights[key];
                        memory.weights[key] = memory.weights[prevKey];
                        memory.weights[prevKey] = curWeight;
                    }
                }
            });
        }
        // increase exploration as pressure increases
        const maxPressure = Math.max(1000, memory.stored.pressureLimit);
        const environmentalStress = Math.min(1, pressure / maxPressure);
        const maxMutationAmount = 0.01 + (environmentalStress * 0.99) ** 2; 
        Object.keys(memory.weights).forEach(key => {
            memory.weights[key] *= (1 - maxMutationAmount / 2) + Math.random() * maxMutationAmount;
            memory.weights[key] = Math.min(memory.weights[key], WEIGHT_MULTIPLIERS[key]);
        });
        if (TRAINING_ENABLED) {
            if (memory.breeding) {
                const contributionA = getWeightSimilarity(memory.parentA.weights, memory.weights);
                const contributionB = getWeightSimilarity(memory.parentB.weights, memory.weights);
                memory.parentA.matches++;
                memory.parentA.fitness -= 0.001 * (contributionA || 0.5);
                memory.parentA.fitness = clamp(memory.parentA.fitness, 0, 1);
                memory.parentB.matches++;
                memory.parentB.fitness -= 0.001 * (contributionB || 0.5);
                memory.parentB.fitness = clamp(memory.parentB.fitness, 0, 1);
            }
            memory.stored.pressure++;
            memory.stored.curMatch++;
            updateHOF();
        }
    }
    weights = memory.weights;

    if (memory.breeding) {
        let updateRequired = false;
        if (tank.wallCollision) { // punish wall collisions severely
            memory.parentA.fitness -= 0.001;
            memory.parentB.fitness -= 0.01;
            updateRequired = true;
        }
        if (tank.missileCollision) { // punish missile collisions much less
            memory.parentA.fitness -= 0.00001;
            memory.parentB.fitness -= 0.00001;
            updateRequired = true;
        }
        if (tank.powerupCollected) { // reward powerup collection
            memory.parentA.fitness *= 1.0001;
            memory.parentB.fitness *= 1.0001;
            updateRequired = true;
        }
        if (updateRequired) {
            updateHOF();
        }
    }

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
        const safetyBuffer = tank.size * weights.missileSafetyBuffer;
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
        const incoming = distAtCpa < safetyBuffer;
        if (incoming && m.distance < safetyBuffer * 10) {
            memory.missileDangerCumulative += (m.distance / (safetyBuffer * 10)) ** 2;
        }
        return incoming;
    }).sort((a, b) => b.priority - a.priority);
    if (tank.missileCollision) {
        memory.missileCollisionDamage += tank.missileCollision.damage;
    }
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

    // 5.2 Scan for new powerups
    memory.timeTillRadarSweep--;
    const powerupsCollectedByMe = memory.powerupsCollected;
    const powerupsCollectedTotal = memory.powerupsCollected + memory.powerupsCollectedByTarget;
    memory.powerupFitness = powerupsCollectedByMe / powerupsCollectedTotal || 0.5;
    const scanInterval = Math.floor(45 + 10 * memory.powerupFitness);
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
    memory.powerups.sort((a, b) => {
        const travelTimeA = a.distance / MAX_ACTUAL_SPEED;
        const travelTimeB = b.distance / MAX_ACTUAL_SPEED;
        const reachA = clamp((a.duration - travelTimeA) / a.duration, 0, 1);
        const reachB = clamp((b.duration - travelTimeB) / b.duration, 0, 1);
        const distWeightA = 1 - a.distance / MAX_DISTANCE;
        const distWeightB = 1 - b.distance / MAX_DISTANCE;
        const amountA = a.amount / MAX_POWERUP_AMOUNT;
        const amountB = b.amount / MAX_POWERUP_AMOUNT;
        a.priority = distWeightA * distWeightA * amountA * reachA;
        b.priority = distWeightB * distWeightB * amountB * reachB;
        return b.priority - a.priority;
    });

    // --- 6. TARGET ENGAGEMENT ---
    const recentAccuracy = getRecentAccuracy(50);
    let vulnerableTargets = 0;
    if (target) {
        // 6.1 Calculate target vulnerability
        const cornerThreshold = MAX_DISTANCE / 6;
        const targetCornerDist = Math.min(
            getDistance(target.x, target.y, MIN_X, MIN_Y),
            getDistance(target.x, target.y, MIN_X, MAX_Y),
            getDistance(target.x, target.y, MAX_X, MIN_Y),
            getDistance(target.x, target.y, MAX_X, MAX_Y),
        );
        memory.energyRatio = tank.energy / (tank.energy + target.energy);
        memory.targetEnergySavings += 1 - Math.abs(target.speed);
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
            0.08 * (1 - Math.abs(getPerpendicularComponent(target))) +
            0.07 * (1 - target.distance / MAX_DISTANCE) +
            0.03 * (recentAccuracy) +
            0.02 * (1 - Math.abs(target.speed)) 
        ) ** 2;
        if (target.vulnerability > target.energyRatio) {
            target.vulnerable = true;
            memory.target = target;
            messageOverride = `${target.name} vulnerable`;
            vulnerableTargets++;
        }
        else {
            target.vulnerable = false;
            memory.target = target;
        }
        // 6.2 Predictive aiming 
        let eventRecord = { ...target };
        let predicted = { ...target };
        let missileTime = target.distance / MISSILE_SPEED;
        let gunWorldAngle = tank.bodyAim + tank.gunAim;
        let turretTurnTime = Math.abs(normalizeAngle(target.angleTo - gunWorldAngle)) / MAX_GUN_TURN_DEGREES;
        /*
         * This loop is outside of the predictPosition function, because I wanted to account for the
         * time it takes to rotate your turret to the position of the target, but I wanted to do so
         * independently of the predictPosition function. This is because the function may be used to
         * predict the positon of an object at a given future iteration, and that shouldnt always be
         * contingent on the guns rotations (if im not aiming at the object).
         */ 
        for (let i = 0; i < 3; i++) {
            const lastX = predicted.x;
            const lastY = predicted.y;
            const prediction = predictPosition(predicted, missileTime + turretTurnTime);
            predicted.x = lastX + (prediction.x - lastX) / 2;
            predicted.y = lastY + (prediction.y - lastY) / 2;
            const newDist = tank.distanceTo(predicted.x, predicted.y);
            missileTime = newDist / MISSILE_SPEED;
            const angleToNewSpot = tank.angleTo(predicted.x, predicted.y);
            turretTurnTime = Math.abs(normalizeAngle(angleToNewSpot - gunWorldAngle)) / MAX_GUN_TURN_DEGREES;
            eventRecord = prediction;
            if (getDistance(lastX, lastY, predicted.x, predicted.y) < MAX_ACTUAL_SPEED / 2) {
                break;
            }
        }
        eventRecord.predicted = predicted;

        // 6.3 Wall-pinning logic 
        const normalizedTargetDistance = predicted.distance / MAX_DISTANCE;
        const aimOffset = (0.75 - normalizedTargetDistance / 2) * (normalizedTargetDistance ** 2);
        const finalAngleToTarget = tank.angleTo(predicted.x, predicted.y);
        targetWallAngle = arena.nearestWallAngle(predicted.x, predicted.y);
        let targetAngleToRef = normalizeAngle(targetWallAngle - finalAngleToTarget);
        let intent = `Engaging ${target.name}`;
        // 6.4 Powerup denial logic
        if (memory.powerups.length > 0) { 
            const closestPowerupToTarget = memory.powerups.reduce((prev, curr) => {
                const distToPrev = getDistance(predicted.x, predicted.y, prev.x, prev.y);
                const distToCurr = getDistance(predicted.x, predicted.y, curr.x, curr.y);
                return (distToCurr < distToPrev) ? curr : prev;
            });
            intent = `Defending ${closestPowerupToTarget.type}`;
            const targePowerupAngle = getAngle(predicted.x, predicted.y, closestPowerupToTarget.x, closestPowerupToTarget.y);
            targetAngleToRef = normalizeAngle(180 + targePowerupAngle - finalAngleToTarget);
        }

        // 6.5 Apply biases and turn gun to desired angle
        const aimBias = (targetAngleToRef > 0) ? -aimOffset : aimOffset;
        let desiredGunAngle = normalizeAngle(finalAngleToTarget + aimBias) - (tank.bodyAim + tank.gunAim);
        desiredGunAngle = normalizeAngle(desiredGunAngle);        
        tank.gunTurn = clamp(desiredGunAngle / MAX_GUN_TURN_DEGREES, -1, 1);

        // 6.6 Firing logic
        const aimRequirement = memory.weights.aimThreshold || 10;
        const aimThreshold = aimRequirement - (aimRequirement - 1) * Math.sqrt(target.distance / MAX_DISTANCE);
        const gunError = Math.abs(desiredGunAngle);
        if (gunError < aimThreshold) {
            const distanceFactor = Math.max(0.1, 1 - normalizedTargetDistance);
            const trajectoryFactor = 1 - Math.abs(getPerpendicularComponent(target));
            const precisionFactor = (aimThreshold - gunError) / aimThreshold;
            let firePower = (
                MAX_MISSILE_ENERGY * 
                (memory.weights.firePower || 1) * 
                (1.25 + 1.75 * recentAccuracy)
            );
            if (target.vulnerability > 0.5) firePower *= 1 + target.vulnerability;
            if (tank.powerup.type === "guncool") firePower /= 2; 
            if (tank.powerup.type === "firepower") firePower *= 2;
            if (tank.powerup.type === "repair") firePower *= 3;
            firePower *= (trajectoryFactor * 0.75 + 0.25);
            firePower *= (distanceFactor ** 2 * 0.9 + 0.1);
            firePower *= (precisionFactor * 0.1 + 0.9);
            firePower = Math.min(MAX_MISSILE_ENERGY, firePower);
            const energyInMissile = firePower * MISSILE_ENERGY_MULTIPLIER;
            const energyToTravel = (predicted.distance / MISSILE_SPEED) * MISSILE_FLIGHT_COST;
            const maxEnergyNeeded = predicted.energy / MISSILE_ENERGY_MULTIPLIER;
            const costToMe = firePower / tank.energy;
            const costToTarget = Math.max(0, energyInMissile - energyToTravel) / target.energy;
            const depletionRate = costToMe / costToTarget * Math.max(0.1, recentAccuracy);
            const energyRatio = memory.energyRatio;
            const missileEnergyOk = energyInMissile - energyToTravel > target.energy / 50;
            const hasGoodShot = depletionRate < energyRatio && missileEnergyOk;
            if (hasGoodShot) {
                if (intent.startsWith("Engaging") && !hasGoodShot) {
                    intent = `Supressing ${target.name}`;
                }
                else if (intent.startsWith("Defending")) {
                    firePower /= 4;
                }
                tank.message = intent;
                const travelTax = (predicted.distance / MISSILE_SPEED) * MISSILE_FLIGHT_COST;
                const killShotPower = (maxEnergyNeeded + travelTax) * 1.05;
                firePower = Math.min(firePower, killShotPower);
                tank.fire(firePower);
            }
            else {
                tank.message = `Targeting ${target.name}`;
            }
        }
        eventRecord.iteration = tank.iteration;
        memory.targetHistory.push(eventRecord);
        memory.target = eventRecord;
    } 
    
    // 6.7 Scan for lost target
    else if (tank.radarAim === 0) {
        tank.gunTurn = 1;
    }

    // --- 7. NAVIGATION ---
    // 7.1 Missile Evasion
    let missileThreats = 0;
    for (const m of incomingMissiles) {
        const missileAngle = tank.angleTo(m.x, m.y);
        const relativeAngle = normalizeAngle(missileAngle - m.aim);        
        const normalizedDistance = m.distance / MAX_DISTANCE;
        const rawStrafe = ((1 - normalizedDistance) * 2) ** 2;
        const strafeAmount = clamp(rawStrafe, 0, 1);        
        const strafeDirection = 90 * Math.sign(relativeAngle) * strafeAmount;
        const evasionAngle = (missileAngle + strafeDirection) * RADIANS;
        const repulsionForce = weights.missiles * (1 + m.priority);        
        applyForce(evasionAngle, repulsionForce);
        missileThreats++;
    }

    // 7.2 Powerup Seeking and Gatekeeping
    let seekingPowerups = 0;
    let denyingPowerup = 0;
    for (const p of memory.powerups) {
        const enemy = memory.target || tank;        
        const energyRatio = tank.energy / (tank.energy + enemy.energy);
        const enemyAccess = 1 - getDistance(enemy.x, enemy.y, p.x, p.y) / MAX_DISTANCE;
        const myAccess = 1 - tank.distanceTo(p.x, p.y) / MAX_DISTANCE;
        const canReachInTime = p.duration >= (p.distance / MAX_ACTUAL_SPEED);
        const riskValue = (enemyAccess * enemy.energy / MAX_TANK_ENERGY) * (p.distance / MAX_DISTANCE) * weights.riskMultiplier; 
        const rewardValue = (myAccess * tank.energy / MAX_TANK_ENERGY) * (p.amount / MAX_POWERUP_AMOUNT) * weights.rewardMultiplier;
        let desparation = (1 - energyRatio) ** 2;
        if (p.type === "energy" && energyRatio < 0.5) desparation *= 1.5;
        const worthRisk = rewardValue + desparation > riskValue * 2;
        // 7.2.1 Powerup seeking
        if (worthRisk && canReachInTime) {
            tank.message = `Seeking ${p.type}`
            const angleToP = tank.angleTo(p.x, p.y) * RADIANS;
            const attractionForce = weights.powerups / Math.max(1, p.distance);
            applyForce(angleToP, attractionForce);
            seekingPowerups++;
        }
        // 7.2.2 Powerup gatekeeping
        else if (riskValue < 0.5 * energyRatio || desparation > 0.75) {
            let highestScore = -Infinity;
            let bestOrbitAngle = 0;
            for (let dir = -90; dir < 90; dir += 30) {
                let wallDist = arena.nearestWallDistance(tank.x, tank.y);
                const testAngleRad = (enemy.angleTo + dir) * RADIANS;
                const iterations = wallDist / Math.abs(tank.actualSpeed);
                let score = 0;
                let simX = tank.x;
                let simY = tank.y;
                for (let i = 1; i <= iterations; i++) {
                    simX += Math.cos(testAngleRad) * MAX_ACTUAL_SPEED;
                    simY += Math.sin(testAngleRad) * MAX_ACTUAL_SPEED;
                    if (!arena.contains(simX, simY, tank.size * 2.5)) {
                        score = -Infinity;
                        break; 
                    }
                    wallDist = arena.nearestWallDistance(simX, simY);
                    score -= (1 - wallDist / MAX_DISTANCE) ** 2 * weights.walls;
                    incomingMissiles.forEach(m => {
                        const mSimX = m.x + MISSILE_SPEED * Math.cos(m.aim * i * RADIANS); 
                        const mSimY = m.y + MISSILE_SPEED * Math.sin(m.aim * i * RADIANS);
                        const distToM = getDistance(simX, simY, mSimX, mSimY);
                        const safetyBuffer = (tank.size + m.size) * 2.5 + m.energy / 4;
                        if (distToM < safetyBuffer) {
                            score -= (1 - distToM / safetyBuffer) ** 2 * weights.missiles;
                            if (distToM < tank.size + m.size * 2) score = -weights.missiles * (m.energy / MAX_MISSILE_ENERGY);
                        }
                    });
                    if (enemy !== tank) {
                        const distToEnemy = getDistance(simX, simY, enemy.x, enemy.y);
                        if (distToEnemy < memory.idealTargetDistance) {
                            score -= (1 - distToEnemy / memory.idealTargetDistance) ** 2 * weights.targets;
                        }
                    }
                    const myDistToP = tank.distanceTo(p.x, p.y);
                    const enemyDistToP = (enemy !== tank) ? getDistance(enemy.x, enemy.y, p.x, p.y) : MAX_DISTANCE / 2;
                    const advantage = ((enemyDistToP - myDistToP) / MAX_DISTANCE) ** 2;
                    score += advantage * weights.powerups * (p.amount / MAX_POWERUP_AMOUNT);
                }
                if (score > highestScore) {
                    highestScore = score;
                    bestOrbitAngle = testAngleRad;
                }
            }
            if (highestScore > 0) {
                applyForce(bestOrbitAngle, weights.powerups);
            }
        }
    }

    // 7.3 Target Distancing & Centering
    let targetThreats = 0;
    if (target) {
        const targetAngleRad = tank.angleTo(target.x, target.y) * RADIANS;
        const targetEnergyRatio = target.energy / (tank.energy + target.energy); 
        let idealDistance = MAX_DISTANCE * Math.max(0, recentAccuracy * targetEnergyRatio);
        idealDistance *= Math.max(0, 1 - target.vulnerability);
        memory.idealTargetDistance = idealDistance;
        let radialForce = (target.distance - idealDistance) / 10;
        radialForce = clamp(radialForce, -weights.targets, weights.targets);
        applyForce(targetAngleRad, radialForce);
        const orbitAngle1 = targetAngleRad + (Math.PI / 2);
        const orbitAngle2 = targetAngleRad - (Math.PI / 2);
        const testDist = 20;
        const posX1 = tank.x + Math.cos(orbitAngle1) * testDist;
        const posY1 = tank.y + Math.sin(orbitAngle1) * testDist;
        const posX2 = tank.x + Math.cos(orbitAngle2) * testDist;
        const posY2 = tank.y + Math.sin(orbitAngle2) * testDist;
        const distToCenter1 = getDistance(posX1, posY1, 0, 0);
        const distToCenter2 = getDistance(posX2, posY2, 0, 0);
        const bestOrbitAngle = distToCenter1 < distToCenter2 ? orbitAngle1 : orbitAngle2;
        const centerDist = getDistance(tank.x, tank.y, 0, 0);
        const orbitStrength = clamp(centerDist / 10, 0, weights.targets);
        applyForce(bestOrbitAngle, orbitStrength);
        if (target.distance < Math.max(tank.size * weights.targetSafetyBuffer, idealDistance / 4)) {
            targetThreats++;
        }
    }

    // 7.4 Wall Avoidance
    let desiredSpeed = 1;
    let nearWall = false;
    const wallDist = arena.nearestWallDistance(tank.x, tank.y);
    const wallAngle = arena.nearestWallAngle(tank.x, tank.y);
    const turningDistance = Math.abs(tank.speed) * 180 / MAX_BODY_TURN_DEGREES;
    const wallSafetyMargin = tank.size * weights.wallSafetyBuffer + turningDistance;
    if (wallDist < wallSafetyMargin) {
        nearWall = true;
        tank.message = "Avoiding wall";
        memory.wallDangerCumulative += (wallDist / wallSafetyMargin) ** 2;;
        const awayAngleRad = (wallAngle + 180) * RADIANS;
        const severityFactor = 1 - (wallDist / (wallSafetyMargin * (1 + Math.abs(tank.speed) / 2)));
        applyForce(awayAngleRad, weights.walls * severityFactor ** 2);
        desiredSpeed = 0.5 * (1 - severityFactor);
    }
    if (tank.wallCollision) {
        memory.wallCollisionDamage += tank.wallCollision.damage;
    }

    // --- 8. APPLY FORCE VECTORS ---
    const jitterIntensity = (1 - Math.max(1, memory.lastPositionFitness / memory.slidingPositionFitness)) * (memory.weights.jitterIntensity || 10);
    forceX += Math.sin(tank.iteration * 0.5) * jitterIntensity;
    forceY += Math.cos(tank.iteration * 0.5) * jitterIntensity;
    const forceMagnitude = getDistance(0, 0, forceX, forceY) / (weights.walls + weights.missiles + weights.targets + weights.powerups);
    memory.avgForceMagnitude = lerp(memory.avgForceMagnitude, forceMagnitude, 0.8);
    if (forceMagnitude > memory.avgForceMagnitude * 0.01) {
        const desiredBodyAngle = getAngle(0, 0, forceX, forceY);
        const bodyTurnDiff = normalizeAngle(desiredBodyAngle - tank.bodyAim);        
        tank.bodyTurn = clamp(bodyTurnDiff / MAX_BODY_TURN_DEGREES, -1, 1);
        tank.speed = desiredSpeed;
        if (Math.abs(bodyTurnDiff) > 90) {
            tank.bodyTurn *= -1;
            tank.speed *= -1;
        }
    }
    // 8.1 Counter-steer gun to maintain aim while body turns
    tank.gunTurn -= tank.bodyTurn * MAX_BODY_TURN_DEGREES / MAX_GUN_TURN_DEGREES;
    // 8.2 Handle radar scans (if radar isn't aligned with gun continue to rotate in the same direction until it is.)
    if (Math.abs(tank.radarAim) > 0) tank.radarTurn = Math.sign(tank.radarAim);

    // 9. --- ENERGY CONSERVATION ---
    memory.urgency = clamp(forceMagnitude / memory.avgForceMagnitude, 0, 1) ** 2;
    const energyGoalMultiplier = memory.weights.energyGoalMultiplier * Math.min(1, 0.9 + tank.iteration / 500);
    const energyGoal = Math.min(MAX_TANK_ENERGY, (memory.target || tank).energy * energyGoalMultiplier);
    const hasLowEnergy = tank.energy < energyGoal;
    const badPosition = memory.positionPerformance < 0.8;
    const hasObjectives = nearWall || missileThreats || targetThreats || vulnerableTargets || seekingPowerups || denyingPowerup || badPosition; 
    // 9.1 Stall to regenerate energy if no objectives
    if (hasLowEnergy && !hasObjectives) {
        tank.speed = 0;
    }
    // 9.2 Scale speed with urgency of objectives
    else if (hasLowEnergy) {
        tank.speed *= Math.min(1, 0.5 + 0.5 * memory.urgency);
    }
    memory.energySavings = 1 - Math.abs(tank.speed);

    // --- 10. DNA MANAGEMENT ---
    // 10.1 Get position performance (used outside of training)
    memory.lastPositionFitness = getPositionFitness();
    memory.ttlPositionFitness += memory.lastPositionFitness;
    memory.avgPositionFitness = memory.ttlPositionFitness / (tank.iteration + 1);
    memory.slidingPositionFitness = lerp(memory.slidingPositionFitness, memory.lastPositionFitness, 0.5);
    memory.positionPerformance = memory.lastPositionFitness / memory.slidingPositionFitness;
    memory.targetEnergyCumulative += memory.target?.energy || tank.energy;
    memory.tankEnergyCumulative += tank.energy;
    memory.energyFitness = memory.tankEnergyCumulative / (memory.tankEnergyCumulative + memory.targetEnergyCumulative);        

     // 10.2 DNA Storage
    if (TRAINING_ENABLED && !memory.saved && arena.tanksRemaining === 1) {
        let hof = memory.stored.hof;
        if (memory.breeding) {
            const hof = memory.stored.hof;
            const parentA = hof[0];
            const parentB = memory.parentB;
            parentA.wins += 1;
            parentB.wins += 1;
            updateHOF();
            const reward = 0.001 / memory.stored.avgWinPercentage;
            const contributionA = getWeightSimilarity(parentA.weights, memory.weights);
            const contributionB = getWeightSimilarity(parentB.weights, memory.weights);
            parentA.fitness += reward * (1 - parentA.matches / memory.stored.highestMatches) * parentA.winPercentage * (contributionA || 0.5);
            parentB.fitness += reward * (1 - parentB.matches / memory.stored.highestMatches) * parentB.winPercentage * (contributionB || 0.5);
        }
        const cullReasons = {
            "archetypes": memory.stored.archetypeCount < memory.stored.curPopulation * DIVERSITY_REQUIREMENT,
            "population": memory.stored.hof.length > HOF_SIZE * 2,
            "pressure": memory.stored.pressure > memory.stored.pressureLimit,
            "diversity": memory.stored.avgDiversity < DIVERSITY_REQUIREMENT,
            "performance": memory.stored.avgWinPercentage < WIN_PERCENTAGE_REQUIREMENT,
            "random": Math.random() < RANDOM_CULL_PROBABILITY
        };
        const shouldCull = hof.length >= HOF_SIZE && (
            cullReasons.archetypes ||
            cullReasons.population ||
            cullReasons.pressure ||
            cullReasons.diversity ||
            cullReasons.performance ||
            cullReasons.random
        );
        if (shouldCull) {
            const originalPopulationSize = memory.stored.hof.length;
            if (cullReasons.archetypes) {
                memory.stored.hof = cullByArchetype(memory.stored.hof, 1);
            }
            memory.stored.pressureLimit = Math.max(memory.stored.pressureLimit, memory.stored.pressure);
            const sortedByWin = [...hof].sort((a, b) => a.winPercentage - b.winPercentage);
            const winPercentageMedian = sortedByWin[Math.floor(sortedByWin.length / 2)].winPercentage;
            const sortedByFit = [...hof].sort((a, b) => a.fitness - b.fitness);
            const fitnessMedian = sortedByFit[Math.floor(sortedByFit.length / 2)].fitness;
            memory.stored.hof = hof.filter((child, index) => {
                if (index < HOF_SIZE * 0.25) return true;
                let survives = true;
                if (child.winPercentage < winPercentageMedian) {
                    if (cullReasons.pressure && child.fitness <= fitnessMedian) survives = false;
                    if (cullReasons.random && Math.random() <= 0.5) survives = false;
                    if (cullReasons.diversity && child.diversity <= DIVERSITY_REQUIREMENT) survives = false;
                }
                if (cullReasons.population && index > HOF_SIZEf) survives = false;
                if (cullReasons.performance && child.winPercentage < WIN_PERCENTAGE_REQUIREMENT) survives = false;
                return survives;
            });
            // update cull stats and reset pressure
            const reason = Object.entries(cullReasons).filter(([key, value]) => value === true).map(([key]) => key)[0];
            memory.stored.culls[reason].count++;
            memory.stored.culls[reason].lastMatch = memory.stored.curMatch;
            memory.stored.culls[reason].lastPercent = 1 - memory.stored.hof.length / originalPopulationSize;
            memory.stored.pressure = 0;
        }
        const rating = 0.45 + 0.1 * clamp(2 * memory.energyFitness - 1, 0, 1);
        const currentFitness = (memory.wallCollisionDamage === 0) ? rating : 0;
        const threshold = (hof.length < HOF_SIZE) ? FITNESS_REQUIREMENT : Math.max(FITNESS_REQUIREMENT, hof[hof.length - 1].fitness);
        const diversity = 1 - getWeightSimilarity(memory.weights);
        if (currentFitness > threshold && diversity > DIVERSITY_REQUIREMENT) {
            if (memory.stored.hof.length >= HOF_SIZE && currentFitness > hof[0].fitness) {
                memory.stored.pressure = 0;
            }
            if (hof.length >= HOF_SIZE - 1) memory.stored.pressure = 0;
            memory.stored.generation++; // Increment generation before pushing
            const currentTrueFitness = 1 / memory.stored.matches;
            hof.push({ 
                archetype: getArchetype({ weights: memory.weights }),
                generation: memory.stored.generation, 
                fitness: currentFitness, 
                trueFitness: currentTrueFitness, 
                confidence: 1 / (memory.stored.highestMatches || 1),
                diversity, 
                weights, 
                matches: 1, 
                wins: 1, 
                winPercentage: 1, 
            });
            hof.sort((a, b) => b.trueFitness - a.trueFitness);
            memory.stored.lastGeneration = memory.stored.curMatch;
            memory.stored.avgDiversity = hof.slice(1).reduce((acc, child) => acc + 1 - getWeightSimilarity(child.weights), 0) / Math.max(1, hof.length - 1);
            memory.stored.hof = hof;
        }
        else {
            if (memory.stored.pressure > currentFitness) { 
                const reduction = clamp(currentFitness, 0, 1) * (memory.stored.lastGeneration / memory.stored.curMatch);
                memory.stored.pressure -= reduction;
            }
        }
        updateHOF();
        memory.saved = true;
    }

    if (messageOverride) tank.message = messageOverride;   


    const drawStrat = (weights, strokeColor) => {
        const multipliers = WEIGHT_MULTIPLIERS;
        const ctx = tank.debug;
        const centerX = 10;
        const centerY = 0;
        const radius = MAX_X * 0.75;        
        const keys = Object.keys(multipliers);
        const numMetrics = keys.length;
        const angleStep = (Math.PI * 2) / numMetrics;

        // 1. Draw Background Hexagon/Web
        ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
        ctx.beginPath();
        for (let i = 0; i < numMetrics; i++) {
            const x = centerX + Math.cos(i * angleStep) * (radius - 15);
            const y = centerY + Math.sin(i * angleStep) * (radius - 15);
            ctx.moveTo(centerX, centerY);
            ctx.lineTo(x, y);
        }
        ctx.stroke();

        // 2. Calculate and Draw Strategy Polygon
        ctx.fillStyle = strokeColor.split("0,").join("200,");
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.beginPath();

        keys.forEach((key, i) => {
            // Normalize the weight (0.0 to 1.0)
            const normalizedValue = clamp(weights[key] / multipliers[key], 0, 1);
            const currentRadius = normalizedValue * radius;
            const x = centerX + Math.cos(i * angleStep) * currentRadius;
            const y = centerY + Math.sin(i * angleStep) * currentRadius;
            ctx.arc(x, y, 2, 0, 2 * Math.PI);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });

        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // 3. Labels
        ctx.font = "10px Roboto";
        ctx.fillStyle = `#ffffff`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
        keys.forEach((key, i) => {
            const x = centerX + Math.cos(i * angleStep) * (radius);
            const y = centerY + Math.sin(i * angleStep) * (radius);
            // Only draw text if you want to see the label names
            ctx.fillText(key, x, y); 
        });
    };

    const shouldDraw = Object.values(rampDraw).includes(true);
    if (shouldDraw) {
        if (rampDraw.bgColor) {
            tank.debug.fillStyle = rampDraw.bgColor;
            tank.debug.fillRect(MIN_X, MIN_Y, MAX_DISTANCE, MAX_DISTANCE);
        }
        if (rampDraw.average) drawStrat(memory.stored.best.weights, "rgba(255, 255, 0, 0.33)");
        // parentA is always memory.stored.best
        if (rampDraw.parentA) drawStrat(memory.stored.best.weights, "rgba(255, 0, 0, 0.33)");
        if (memory.breeding) {
            if (rampDraw.parentB) drawStrat(memory.parentB.weights, "rgba(0, 0, 255, 0.33)");
            if (rampDraw.child) drawStrat(memory.weights, "rgba(255, 0, 255, 0.33)");
        }
    }
    return tank;
}