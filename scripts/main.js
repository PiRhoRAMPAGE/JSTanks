let gameId = 0;
let gameOver = false;
let errorDetected = false;
let iteration = 0;
let tanks = [];
let arena = {
    time: 0,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    tanks: tanks,
    airplanes: [],
    missiles: [],
    powerups: [],
    powerupsSpawned: 0,
};
let winCounts = [0, 0];
let powerupsSpawned = 0;
let powerupsCollected = [0, 0];
let powerupsCollectedPercentage = [0, 0];
let avgScore = [0, 0];
let matchScore = {};
let winsData = {};
let scorePercentage = {};
let avgDominance = [0, 0];
let winPercentage = {};
let gameCount = 0;
let missilesFired = [0, 0];
let missilesHit = [0, 0];
let tankCollisions = [0, 0];
let missileCollisions = [0, 0];
let missileInterceptions = [0, 0];
let wallCollisions = [0, 0];
let accuracy = {};
let energy = [0, 0];
let avgEnergy = {};
let totalGameDuration = 0;
let gameTimeInSeconds = 0;
let lastTime = 0;
let gameLooper = null;
let leaderboard = getMemory(GLOBAL_STORAGE_KEY) || {};


const background = document.getElementById("bgImage");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
canvas.width = ARENA_WIDTH;
canvas.height = ARENA_HEIGHT;
selTankA.focus();

document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && divTanks.style.display !== "none") {
        let confirmed = true;
        if (getSelectedTankA() === getSelectedTankB()) {
            confirmed = confirm("Stats will be unavailable if you battle a tank against itself.");
        }
        if (confirmed) {
            divTanks.style.display = "none";
            startGame();
        }
    }
});

document.addEventListener("DOMContentLoaded", () => {
    if (urlParams.has("start")) {
        divTanks.style.display = "none";
        setTimeout(startGame, 500);
    }
});

function startGame() {
    if (gameLooper) clearTimeout(gameLooper);
    canvas.focus();
    gameLooper = null;
    restart = true;
    gameOver = false;
    iteration = 0;
    tanks = [];
    arena = {
        time: 0,
        width: canvas.width,
        height: canvas.height,
        tanks: tanks,
        airplanes: [],
        missiles: [],
        powerups: [],
        powerupsSpawned: 0,
    };
    winCounts = [0, 0];
    powerupsSpawned = 0;
    powerupsCollected = [0, 0];
    powerupsCollectedPercentage = [0, 0];
    avgScore = [0, 0];
    matchScore = {};
    winsData = {};
    scorePercentage = {};
    winPercentage = {};
    gameCount = 0;
    missilesFired = [0, 0];
    missilesHit = [0, 0];
    tankCollisions = [0, 0];
    missileCollisions = [0, 0];
    wallCollisions = [0, 0];
    accuracy = {};
    energy = [0, 0];
    avgEnergy = {};
    totalGameDuration = 0;
    gameTimeInSeconds = 0;
    lastTime = 0;
    gameLoop();
}

function newGame() {
    if (isTournament && tournamentIndex >= tournamentMatch.length) {
        return;
    }
    if (!document.getElementById("toggleView").checked) {
        // Do not set the current page to "ranks", so that when animations are enabled, the game will return to the main screen ("tanks").
        showRanks(false); 
    }
    iteration = 0;
    tanks = [];
    arena = {
        time: 0,
        width: canvas.width,
        height: canvas.height,
        tanks: tanks,
        airplanes: [],
        missiles: [],
        powerups: [],
        powerupsSpawned: 0,
    };
    gameOver = false;
    gameCount++;

    const distance = (Math.min(canvas.width, canvas.height) / 2) * 0.7;
    let angle = Math.random() * 360;

    // Define tanks
    let x = distance * Math.cos(angle * Math.PI / 180);
    let y = distance * Math.sin(angle * Math.PI / 180);
    // Use the selected tank A AI
    const tankAFunction = typeof getSelectedTankA === "function" ? getSelectedTankA() : tankAMain;
    tanks[0] = new Tank(tankFileA, tankAFunction, 0, x, y, getRandomColorHex(), winCounts[0]);

    x = distance * Math.cos(180 + angle * Math.PI / 180);
    y = distance * Math.sin(180 + angle * Math.PI / 180);
    // Use the selected tank B AI
    const tankBFunction = typeof getSelectedTankB === "function" ? getSelectedTankB() : tankBMain;
    tanks[1] = new Tank(tankFileB, tankBFunction, 1, x, y, getRandomColorHex(), winCounts[1]);

    // Randomize tank order to eliminate positional advantages
    tanks = shuffleArray(tanks);

    // Define the arena
    arena = {
        time: 0,
        width: canvas.width,
        height: canvas.height,
        tanks: tanks,
        airplanes: [],
        missiles: [],
        powerups: [],
        powerupsSpawned: 0,
    }

}

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

document.addEventListener("DOMContentLoaded", () => {
    gamepad.initialize();
});

function gameLoop() {
    lastTime = 0;
    newGame(); // Initialize the first game
    animate(0); // Start the animation loop
}

function animate(currentTime) {
    if (errorDetected) {
        if (gameLooper) clearTimeout(gameLooper);
        return; 
    }
    gameLooper = setTimeout(() => {
        // I would prefer to use requestAnimationFrame, but for some reason it was causing issues
        animate(Date.now());
    }, 1000 / fps);


    let gameSpeed;
    const speedValue = document.getElementById("selSpeed").value;
    if (speedValue < 0) {
        fps = 60 / (1 + Math.abs(speedValue));
        gameSpeed = 1;
    }
    else {
        fps = 60;
        gameSpeed = speedValue;
    }

    const deltaTime = (currentTime - lastTime) / 1000;
    lastTime = currentTime;
    const frameDuration = 1 / fps;

    if (deltaTime < frameDuration) {
        return;
    }

    if (paused) {
        ctx.fillStyle = "#00000001";
        ctx.strokeStyle = "#ffffff";
        ctx.fillRect(0, 0, arena.width, arena.height);
        ctx.strokeRect(0, 0, arena.width, arena.height);
        ctx.save();
        ctx.translate(0, 0);
        ctx.font = "32px 'Press start 2P'";
        ctx.fillStyle = `#ffffff`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("Paused", arena.width / 2, arena.height / 2 - 16);
        ctx.font = "14px 'Press start 2P'";
        ctx.fillText(`Press "0" to resume`, arena.width / 2, arena.height / 2 + 5);
        ctx.restore();
        return;
    }

    if ((stepMode && !stepNextFrame)) return;
    stepNextFrame = !stepMode;

    if (!showAnimation.checked && !paused) gameSpeed = MAX_ITERATIONS;

    for (let i = 0; i < gameSpeed; i++) {
        // Exit conditions
        if (!arena || arena.tanksRemaining === 0 || errorDetected) {
            return;
        }
        if (gameCount > MAX_MATCHES) {
            if (isTournament) {
                if (getNextMatch()) {
                    startGame(); // Just reset the state and keep going!
                    return;
                } 
                else {
                    alert("Tournament Complete!");
                    showRanks(true);
                    return;
                }
            } else {
                location.reload();
                break;
            }
        }
        // Update gamepad states
        gamepad.update();

        // Spawn powerups
        if (powerupsEnabled.checked && Math.random() < SPAWN_POWERUP_PROBABILITY) {
            spawnPowerup();
        }
        arena.powerupsSpawned = powerupsSpawned;

        // Clear the canvas
        if (showAnimation.checked) {
            ctx.drawImage(background, 0, 0, arena.width, arena.height);
        }

        // Show stats
        if (showAnimation.checked) {
            const players = tanks.sort((a, b) => { return a.index - b.index });
            const p1 = players[0];
            const p2 = players[1];
            const energyBarWidth = 163;
            try {

                // Show timer
                ctx.save();
                ctx.translate(0, 0);
                ctx.font = "12px 'Press start 2P'";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 1;
                ctx.fillStyle = `#ffffff`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.strokeText(iteration, arena.width / 2, 10);
                ctx.fillText(iteration, arena.width / 2, 10);
                ctx.restore();

                // Show tank A energy
                let energyWidth = Math.min(1000, p1.energy) / MAX_TANK_ENERGY;
                ctx.fillStyle = p1.color;
                ctx.fillRect(6, 3, energyBarWidth * energyWidth, 10);
                ctx.strokeStyle = "#ffffff";
                ctx.strokeRect(6, 3, energyBarWidth, 10);

                // Show tank A name
                ctx.font = "8px 'Press start 2P'";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 0.7;
                ctx.fillStyle = "#ffffff";
                ctx.textAlign = "left";
                ctx.textBaseline = "middle";
                ctx.strokeText(p1.name, 8, 8);
                ctx.fillText(p1.name, 8, 8);

                // Show tank A score
                let pickup = (p1.powerup.amount > 0) ? p1.powerup.symbol : "";
                ctx.font = "7px 'Press start 2P'";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 1;
                ctx.fillStyle = "#ffffff";
                ctx.strokeText(`${~~avgScore[p1.index] + ~~p1.matchScore}`, 6, 19);
                ctx.fillText(`${~~avgScore[p1.index] + ~~p1.matchScore} ${pickup}`, 6, 19);

                // Show tank A wins
                ctx.textAlign = "right";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 1;
                ctx.strokeText(`${winCounts[p1.index]}`, energyBarWidth + 6, 19);
                ctx.fillText(`${winCounts[p1.index]}`, energyBarWidth + 6, 19);
                ctx.restore();


                // Show tank B energy
                energyWidth = Math.min(1000, p2.energy) / MAX_TANK_ENERGY;
                ctx.fillStyle = p2.color;
                ctx.fillRect(arena.width - 6 - energyBarWidth * energyWidth, 3, energyBarWidth * energyWidth, 10);
                ctx.strokeStyle = "#ffffff";
                ctx.strokeRect(arena.width - 6 - energyBarWidth, 3, energyBarWidth, 10);


                // Show tank B name
                ctx.save();
                ctx.font = "8px 'Press start 2P'";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 0.7;
                ctx.fillStyle = "#ffffff";
                ctx.textAlign = "right";
                ctx.textBaseline = "middle";
                ctx.strokeText(p2.name, arena.width - 8, 8);
                ctx.fillText(p2.name, arena.width - 8, 8);

                // Show tank B score
                pickup = (p2.powerup.amount) > 0 ? p2.powerup.symbol : "";
                ctx.font = "7px 'Press start 2P'";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 1;
                ctx.fillStyle = "#ffffff";
                ctx.strokeText(`${~~avgScore[p2.index] + ~~p2.matchScore}`, arena.width - 6, 19);
                ctx.fillText(`${pickup} ${~~avgScore[p2.index] + ~~p2.matchScore}`, arena.width - 6, 19);

                // Show tank B wins
                ctx.textAlign = "left";
                ctx.strokeStyle = "#000000";
                ctx.lineWidth = 1;
                ctx.strokeText(`${winCounts[p2.index]}`, arena.width - energyBarWidth - 6, 19);
                ctx.fillText(`${winCounts[p2.index]}`, arena.width - energyBarWidth - 6, 19);
                ctx.restore();

            } catch (e) { console.error(e) }
        }

        arena.gameCount = gameCount;
        arena.tanksRemaining = arena.tanks?.length || 0;
        arena.missileInterception = allowBlocking.checked;

        arena.powerups = arena.powerups.filter((powerup) => {
            powerup.update(ctx, arena);
            if (showAnimation.checked && powerup.draw) powerup.draw(ctx, arena);
            return powerup.state !== "dead";
        });

        arena.missiles = arena.missiles.filter((missile) => {
            missile.update(ctx, arena);
            if (showAnimation.checked) missile.draw(ctx, arena);
            return missile.state !== "dead";
        });

        arena.tanks = arena.tanks.filter((tank) => {
            try {
                for (let tSpeed = 0; tSpeed < tank.speedMultiplier; tSpeed++) {
                    tank.update(ctx, arena);
                }
                if (showAnimation.checked) tank.draw(ctx);
                return tank.state !== "dead";
            }
            catch (e) {
                showError(e);
            }
        });

        arena.airplanes = arena.airplanes.filter((airplane) => {
            airplane.update(ctx, arena);
            if (showAnimation.checked) airplane.draw(ctx, arena);
            if (gameOver && airplane.motorSound) airplane.motorSound.pause();
            return airplane.state !== "dead";
        });

        // Game over
        if (iteration === MAX_ITERATIONS) {
            let winner = { name: "Draw" };
            if (tanks[0].matchScore > tanks[1].matchScore) {
                winner = tanks[0];
            }
            else if (tanks[1].matchScore > tanks[0].matchScore) {
                winner = tanks[1];
            }
            if (tanks[0].energy > tanks[1].energy) {
                winner = tanks[0];
            }
            else if (tanks[1].energy > tanks[0].energy) {
                winner = tanks[1];
            }
            if (winner.index || winner.index === 0) {
                winCounts[winner.index]++;
            }
            logGameData(winner);
            tanks[0].state = "dead";
            tanks[1].state = "dead";
        }
        if (arena.tanks.length === 0 && !gameOver) {
            let winner = { name: "Draw" };
            if (tanks[0].matchScore > tanks[1].matchScore) {
                winner = tanks[0];
            }
            else if (tanks[1].matchScore > tanks[0].matchScore) {
                winner = tanks[1];
            }
            logGameData(winner);
            newGame();
        }
        if (arena.tanks.length < 2 && !gameOver) {
            gameOver = true;
            const winner = arena.tanks[0];
            if (!winCounts[winner.index]) {
                winCounts[winner.index] = 0;
            }
            winner.message = winner.victoryMessage;
            winner.showMessage = 50;
            winCounts[winner.index]++;
            logGameData(winner);
            if (gameSpeed < 100) {
                setTimeout(newGame, 1000 / gameSpeed);
            }
            else {
                newGame();
            }
        }

        // Increment iteration
        if (!gameOver || gameCount > MAX_MATCHES) {
            iteration++;
        }
        else {
            break;
        }
    }

}


function logGameData(winner) {
    // Don't log stats if the tanks are the same or itll prolly fuck shit up
    if (tanks[0].name === tanks[1].name) {
        return;
    }
    tanks = tanks.sort((a, b) => a.index - b.index);
    energy[0] += tanks[0].energy;
    energy[1] += tanks[1].energy;
    powerupsCollected[0] += tanks[0].powerupsCollected;
    powerupsCollected[1] += tanks[1].powerupsCollected;
    if (powerupsSpawned > 0) {
        powerupsCollectedPercentage[0] = Math.round((powerupsCollected[0] / powerupsSpawned) * 10000) / 100;
        powerupsCollectedPercentage[1] = Math.round((powerupsCollected[1] / powerupsSpawned) * 10000) / 100;
    }
    else {
        powerupsCollectedPercentage[0] = 0;
        powerupsCollectedPercentage[1] = 0;
    }
    tankCollisions[0] += tanks[0].tankCollisions;
    tankCollisions[1] += tanks[1].tankCollisions;
    wallCollisions[0] += tanks[0].wallCollisions;
    wallCollisions[1] += tanks[1].wallCollisions;
    missileCollisions[0] += tanks[0].missileCollisions;
    missileCollisions[1] += tanks[1].missileCollisions;
    missileInterceptions[0] += tanks[0].missileInterceptions;
    missileInterceptions[1] += tanks[1].missileInterceptions;
    avgEnergy[0] = ~~(energy[0] / gameCount);
    avgEnergy[1] = ~~(energy[1] / gameCount);
    avgScore[0] = (avgScore[0] * (gameCount - 1) + tanks[0].matchScore) / gameCount;
    avgScore[1] = (avgScore[1] * (gameCount - 1) + tanks[1].matchScore) / gameCount;
    matchScore[0] = tanks[0].matchScore;;
    matchScore[1] = tanks[1].matchScore;;
    scorePercentage[0] = ~~(avgScore[0] / (avgScore[0] + avgScore[1]) * 10000) / 100;
    scorePercentage[1] = ~~(avgScore[1] / (avgScore[0] + avgScore[1]) * 10000) / 100;
    winsData[0] = winCounts[0];
    winsData[1] = winCounts[1];
    winPercentage[0] = ~~((winCounts[0] / gameCount) * 10000) / 100;
    winPercentage[1] = ~~((winCounts[1] / gameCount) * 10000) / 100;
    missilesHit[0] += tanks[0].missilesHit;
    missilesHit[1] += tanks[1].missilesHit;
    missilesFired[0] += tanks[0].missilesFired;
    missilesFired[1] += tanks[1].missilesFired;
    accuracy[0] = ~~((missilesHit[0] / missilesFired[0]) * 10000) / 100;
    accuracy[1] = ~~((missilesHit[1] / missilesFired[1]) * 10000) / 100;
    totalGameDuration += iteration;

    tanks[0].elo = tanks[0]?.elo || leaderboard[tanks[0].name]?.elo || 1500;
    tanks[1].elo = tanks[1]?.elo || leaderboard[tanks[1].name]?.elo || 1500;
    const elos = calculateElos(tanks[0], tanks[1], winner);
    tanks[0].elo = elos.a;
    tanks[1].elo = elos.b;

    if (winner.name !== "Draw") {
        updateLeaderboard(winner, tanks);
    }

    const shouldUpdate = gameCount % 100 === 0;
    if (!showAnimation.checked && !shouldUpdate) return;

    const dominance = [
        matchScore[0] / (matchScore[0] + matchScore[1]) * 100,
        matchScore[1] / (matchScore[0] + matchScore[1]) * 100
    ];
    avgDominance[0] = (avgDominance[0] * (gameCount - 1) + dominance[0]) / gameCount;
    avgDominance[1] = (avgDominance[1] * (gameCount - 1) + dominance[1]) / gameCount;
    const matchStats = [
        {
            "Statistic": "Wins",
            ...{ [tanks[0].name]: winsData[0] },
            ...{ [tanks[1].name]: winsData[1] },
            "Difference": Math.abs(winsData[0] - winsData[1]),
        },
        {
            "Statistic": "Win %",
            ...{ [tanks[0].name]: winPercentage[0] },
            ...{ [tanks[1].name]: winPercentage[1] },
            "Difference": ~~(Math.abs(winPercentage[0] - winPercentage[1]) * 100) / 100,
        },
        {
            "Statistic": "Elo",
            ...{ [tanks[0].name]: Math.round(tanks[0].elo) },
            ...{ [tanks[1].name]: Math.round(tanks[1].elo) },
            "Difference": Math.abs(Math.round(tanks[0].elo - tanks[1].elo)),
        },
        {
            "Statistic": "Dominance",
            ...{ [tanks[0].name]: Math.round(dominance[0] * 100) / 100},
            ...{ [tanks[1].name]: Math.round(dominance[1] * 100) / 100},
            "Difference": Math.round(Math.abs(dominance[0] - dominance[1]) * 100) / 100,
        },
        {
            "Statistic": "Avg Dominance",
            ...{ [tanks[0].name]: Math.round(avgDominance[0] * 100) / 100 },
            ...{ [tanks[1].name]: Math.round(avgDominance[1] * 100) / 100 },
            "Difference": Math.round(Math.abs(avgDominance[0] - avgDominance[1]) * 100) / 100,
        },
        {
            "Statistic": "Avg Energy",
            ...{ [tanks[0].name]: avgEnergy[0] },
            ...{ [tanks[1].name]: avgEnergy[1] },
            "Difference": Math.abs(avgEnergy[0] - avgEnergy[1]),
        },
        {
            "Statistic": "Accuracy %",
            ...{ [tanks[0].name]: accuracy[0] },
            ...{ [tanks[1].name]: accuracy[1] },
            "Difference": Math.abs(Math.round((accuracy[0] - accuracy[1]) * 100) / 100),
        },
        {
            "Statistic": "Powerups Collected",
            ...{ [tanks[0].name]: powerupsCollected[0] },
            ...{ [tanks[1].name]: powerupsCollected[1] },
            "Difference": ~~Math.abs(powerupsCollected[0] - powerupsCollected[1]),
        },
        {
            "Statistic": "Powerups Collected %",
            ...{ [tanks[0].name]: powerupsCollectedPercentage[0] },
            ...{ [tanks[1].name]: powerupsCollectedPercentage[1] },
            "Difference": ~~Math.abs(powerupsCollectedPercentage[0] - powerupsCollectedPercentage[1]),
        },
        {
            "Statistic": "Missile Interceptions",
            ...{ [tanks[0].name]: missileInterceptions[0] },
            ...{ [tanks[1].name]: missileInterceptions[1] },
            "Difference": Math.abs(missileInterceptions[0] - missileInterceptions[1]),
        },
        {
            "Statistic": "Missile Collisions",
            ...{ [tanks[0].name]: missileCollisions[0] },
            ...{ [tanks[1].name]: missileCollisions[1] },
            "Difference": Math.abs(missileCollisions[0] - missileCollisions[1]),
        },
        {
            "Statistic": "Tank Collisions",
            ...{ [tanks[0].name]: tankCollisions[0] },
            ...{ [tanks[1].name]: tankCollisions[1] },
            "Difference": 0,
        },
        {
            "Statistic": "Wall Collisions",
            ...{ [tanks[0].name]: wallCollisions[0] },
            ...{ [tanks[1].name]: wallCollisions[1] },
            "Difference": Math.abs(wallCollisions[0] - wallCollisions[1]),
        },
    ];
    
    const gameWinner = (winCounts[0] > winCounts[1]) ? ((winCounts[0] === winCounts[1]) ? "Draw" : tanks[0].name) : tanks[1].name;
    const draws = Math.abs(gameCount - winCounts[0] - winCounts[1]);
    const gameStats = {
        "Total Matches": gameCount,
        "Total Game Time": formatTime(gameTimeInSeconds),
        "Average FPS": ~~(totalGameDuration / gameTimeInSeconds),
        "Total Game Iterations": totalGameDuration,
        "Last Match Iterations": iteration,
        "Average Match Iterations": Math.round(totalGameDuration / gameCount),
        "Total Powerups Spawned": arena.powerupsSpawned,
        "Number of Draws": draws + ` (${Math.round(draws / gameCount * 10000) / 100}%)`,
        "Victory Message": (winner.victoryMessage || "Draw."),
        "Match Winner": winner.name,
        "Game Winner": gameWinner,
    }
    const stats = {
        "matches": gameCount,
        "game_stats": gameStats,
        "match_stats": matchStats
    }
    console.log(`%c Matches ${gameCount}`, "font-size: 32px;");
    console.table(gameStats);
    console.table(matchStats);
    if (isTournament) {
        const timeDif = getTimeDifference(tournamentStart, Date.now());
        console.log(`%c Tournament ${timeDif} ${Math.round(10000 * tournamentIndex / tournamentMatch.length) / 100}%`, "font-size: 16px;");        
    }
    console.log();
}

setInterval(() => {
    if (!paused && document.getElementById("selSpeed").value !== 0) {
        gameTimeInSeconds++;
    }
}, 1000);

window.addEventListener("error", (e) => {
    errorDetected = true;
    if (gameLooper) clearTimeout(gameLooper);
    selGameSpeed.value = 0;    
    ctx.fillStyle = "rgba(255, 0, 0, 0.5)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);    
    console.error("Engine halted due to error:", e);
    alert("An error has occured. Check the console for more details.");
});

function showError(error) {
    errorDetected = true;
    if (gameLooper) clearTimeout(gameLooper);
    error = JSON.stringify(error, null, 2);
    const overlay = document.getElementById("overlay");
    overlay.style.zIndex = "9999";
    overlay.innerHTML = `<pre>${error}</pre>`;
    overlay.style.display = "block";
}

function formatTime(seconds) {
    const s = seconds % 60;
    const m = Math.floor((seconds / 60) % 60);
    const h = Math.floor(seconds / (60 * 60));
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}




function getMemory(key) {
    try {
        const item = localStorage.getItem(key);
        return item ? JSON.parse(item) : null;
    }
    catch (e) {
        console.error("Error parsing memory for key \"" + key + "\":", e);
        return null;
    }
}

function commitMemory(key, data) {
    try {
        localStorage.setItem(key, JSON.stringify(data, null, 2));
    }
    catch (e) {
        console.error("Error committing memory for key \"" + key + "\":", e);
    }
}


function calculateTotals(tankName) {
    let totalWinPercentages = 0;
    let numberOfOpponents = 0;
    let totalWins = 0;
    let totalLosses = 0;
    let totalMatches = 0;
    let aggregatedScore = 0;
    let aggregatedScorePercentage = 0;
    let aggregatedAvgExecutionTime = 0;

    if (!leaderboard[tankName]) {
        return { average: 0, wins: 0, losses: 0, matches: 0, avgScore: 0 };
    }


    const adversaries = Object.keys(leaderboard[tankName]);
    for (const adversaryName of adversaries) {
        if (adversaryName.startsWith("_") || adversaryName === 'elo' || adversaryName === 'whr') {
            continue;
        }
        const stats = leaderboard[tankName][adversaryName];
        if (stats && stats.matches > 0) {
            totalWinPercentages += stats.average;
            totalWins += stats.wins;
            totalLosses += stats.losses;
            totalMatches += stats.matches;
            aggregatedScore += (stats.totalScore || 0);
            aggregatedScorePercentage += (stats.totalScorePercentage || 0);
            aggregatedAvgExecutionTime += (stats.avgExecutionTime * stats.matches || 0);
            numberOfOpponents++;
        }
    }

    return {
        average: numberOfOpponents > 0 ? totalWinPercentages / numberOfOpponents : 0,
        wins: totalWins,
        losses: totalLosses,
        matches: totalMatches,
        avgScore: totalMatches > 0 ? aggregatedScore / totalMatches : 0 ,
        avgScorePercentage: totalMatches > 0 ? aggregatedScorePercentage / totalMatches : 0,
        avgExecutionTime: totalMatches > 0 ? aggregatedAvgExecutionTime / totalMatches : 0,
    };
}

function updateLeaderboard(winner, tanks) {
    const sortedTanks = [...tanks].sort((a, b) => { return a.name.localeCompare(b.name) });
    const tankA = sortedTanks[0];
    const tankB = sortedTanks[1];
    const tankAName = tankA.name;
    const tankBName = tankB.name;
    if (!leaderboard[tankAName]) {
        leaderboard[tankAName] = {};
    }
    if (!leaderboard[tankBName]) {
        leaderboard[tankBName] = {};
    }
    if (!leaderboard[tankAName][tankBName]) {
        leaderboard[tankAName][tankBName] = { average: 0, wins: 0, losses: 0, matches: 0, totalScore: 0, totalScorePercentage: 0, avgExecutionTime: 0, ttlExecutionTime: 0 };
    }
    if (!leaderboard[tankBName][tankAName]) {
        leaderboard[tankBName][tankAName] = { average: 0, wins: 0, losses: 0, matches: 0, totalScore: 0, totalScorePercentage: 0, avgExecutionTime: 0, ttlExecutionTime: 0 };
    }
    const h2hAB = leaderboard[tankAName][tankBName];
    const h2hBA = leaderboard[tankBName][tankAName];
    h2hAB.totalScore += tankA.matchScore;
    h2hBA.totalScore += tankB.matchScore;    
    h2hAB.ttlExecutionTime += tankA.avgExecutionTime;
    h2hBA.ttlExecutionTime += tankB.avgExecutionTime;    
    h2hAB.avgExecutionTime = h2hAB.ttlExecutionTime / h2hAB.matches;
    h2hBA.avgExecutionTime = h2hBA.ttlExecutionTime / h2hBA.matches;    
    const matchTotal = tankA.matchScore + tankB.matchScore;
    if (matchTotal > 0) {
        h2hAB.totalScorePercentage += (tankA.matchScore / matchTotal) * 100;
        h2hBA.totalScorePercentage += (tankB.matchScore / matchTotal) * 100;
    } 
    else {
        h2hAB.totalScorePercentage += 50;
        h2hBA.totalScorePercentage += 50;
    }    
    h2hAB.matches++;
    h2hBA.matches++;
    if (winner && winner.name && winner.name !== "Draw") {
        if (winner.name === tankAName) {
            h2hAB.wins++;
            h2hBA.losses++;
        }
        else if (winner.name === tankBName) {
            h2hBA.wins++;
            h2hAB.losses++;
        }
    }
    h2hAB.average = Math.round(h2hAB.wins / h2hAB.matches * 10000) / 100;
    h2hBA.average = Math.round(h2hBA.wins / h2hBA.matches * 10000) / 100;
    const totalsA = calculateTotals(tankAName);
    const totalsB = calculateTotals(tankBName);
    leaderboard[tankAName]._avgScore = totalsA.avgScore;
    leaderboard[tankBName]._avgScore = totalsB.avgScore;
    leaderboard[tankAName]._avgExecutionTime = totalsA.avgExecutionTime;
    leaderboard[tankBName]._avgExecutionTime = totalsB.avgExecutionTime;
    leaderboard[tankAName]._avgScorePercentage = totalsA.avgScorePercentage;
    leaderboard[tankBName]._avgScorePercentage = totalsB.avgScorePercentage;
    leaderboard[tankAName].elo = tankA.elo;
    leaderboard[tankAName]._average = totalsA.average;
    leaderboard[tankAName]._total = totalsA.matches;
    leaderboard[tankAName]._total_wins = totalsA.wins;
    leaderboard[tankAName]._total_losses = totalsA.losses;
    leaderboard[tankBName].elo = tankB.elo;
    leaderboard[tankBName]._average = totalsB.average;
    leaderboard[tankBName]._total = totalsB.matches;
    leaderboard[tankBName]._total_wins = totalsB.wins;
    leaderboard = updateLeaderboardWithWHR(leaderboard);
    document.getElementById("divLeaderboard").innerHTML = generateLeaderboardTable();
    commitMemory(GLOBAL_STORAGE_KEY, leaderboard);
}


function generateLeaderboardTable() {
    leaderboard = updateLeaderboardWithWHR(leaderboard);
    let tableHTML = `<br><h3>Tank's Ranks</h3>`;
    tableHTML += `<table id="tblLeaderboard">`;
    const tankNames = Object.keys(leaderboard).sort((a, b) => {
        const avgA = leaderboard[a].whr || 0;
        const avgB = leaderboard[b].whr || 0;
        return avgB - avgA;
    });
    if (tankNames.length > 0) {
        tableHTML += `<thead><tr><th>Tank</th><th>Exec. (&micro;s)</th><th>Elo</th><th>WHR</th><th>Dominance</th><th>Win Rate</th><th>Matches</th></tr></thead><tbody>`;
    }
    tankNames.forEach((tankAName) => {
        const tankAOverallStats = leaderboard[tankAName];
        const tankAOverallDominance = tankAOverallStats ? (tankAOverallStats._avgScorePercentage || 0) : 0;
        const tankAOverallWinPct = tankAOverallStats ? (tankAOverallStats._average || 0) : 0;
        tableHTML += `<tr class="trHeader" onclick="toggleVsRows('${tankAName}')" style="cursor:pointer;">`;
        tableHTML += `<td><strong>${tankAName}</strong></td>`;
        tableHTML += `<td class="col-stats"><strong>${(tankAOverallStats._avgExecutionTime || 0).toFixed(2)}</strong></td>`;
        tableHTML += `<td class="col-stats"><strong>${Math.round(tankAOverallStats.elo)}</strong></td>`;
        tableHTML += `<td class="col-stats"><strong>${Math.round(tankAOverallStats.whr)}</strong></td>`;
        tableHTML += `<td class="col-stats"><strong>${(tankAOverallDominance.toFixed(2))}%</strong></td>`;
        tableHTML += `<td class="col-stats"><strong>${tankAOverallWinPct.toFixed(2)}%</strong></td>`;
        tableHTML += `<td class="col-stats"><strong>${tankAOverallStats._total}</strong></td>`;
        tableHTML += `</tr>`;
        tankNames.forEach((tankBName) => {
            if (tankAName === tankBName) return;
            const tankBOverallStats = leaderboard[tankBName];
            const h2hAB = leaderboard[tankAName] ? leaderboard[tankAName][tankBName] : null;
            if (h2hAB && h2hAB.matches > 0) {
                const tankAWinPct = (h2hAB.wins / h2hAB.matches) * 100;
                let eloDif = Math.round(tankAOverallStats.elo - tankBOverallStats.elo);
                if (eloDif === 0) eloDifColor = "#dadb8a";
                if (eloDif < 0) eloDifColor = "#ff6666";
                if (eloDif > 0) {
                    eloDifColor = "#66ff66";
                    eloDif = `+${eloDif}`;
                }
                let whrDif = Math.round(tankAOverallStats.whr - tankBOverallStats.whr);
                if (whrDif === 0) whrDifColor = "#dadb8a";
                if (whrDif < 0) whrDifColor = "#ff6666";
                if (whrDif > 0) {
                    whrDifColor = "#66ff66";
                    whrDif = `+${whrDif}`;
                }               
                const isCurrentMatchup = tankAName === tanks[0]?.name || tankAName === tanks[1]?.name;
                const display = isCurrentMatchup ? "table-row" : "none";
                const h2hAvgDominance = h2hAB.totalScorePercentage / h2hAB.matches; 
                let winColor = "#dadb8a";
                if (tankAWinPct < 50) winColor = "#ff6666";
                if (tankAWinPct > 50) winColor = "#66ff66";
                let domColor = "#dadb8a";
                if (h2hAvgDominance < 50) domColor = "#ff6666";
                if (h2hAvgDominance > 50) domColor = "#66ff66";
                tableHTML += `<tr class="child-row" data-parent="${tankAName}" style="display:${display}; background-color: #2a2a2a;">`;
                tableHTML += `<td class="col-vs-name" style="padding-left: 20px;">vs. ${tankBName}</td>`;
                tableHTML += `<td clsss="col-stats">${(h2hAB.avgExecutionTime || 0).toFixed(2)}</td>`;
                tableHTML += `<td clsss="col-stats" style="color: ${eloDifColor}">${eloDif}</td>`;
                tableHTML += `<td clsss="col-stats" style="color: ${whrDifColor}">${whrDif}</td>`;
                tableHTML += `<td clsss="col-stats" style="color: ${domColor}">${h2hAvgDominance.toFixed(2)}%</td>`;
                tableHTML += `<td clsss="col-stats" style="color: ${winColor}">${tankAWinPct.toFixed(2)}%</td>`;
                tableHTML += `<td class="col-stats">${h2hAB.matches}</td>`;
                tableHTML += `</tr>`;
            }
        });
    });
    if (isTournament) {
        const timeDif = getTimeDifference(tournamentStart, Date.now());
        const matchDecimal = gameCount / MAX_MATCHES;
        const tournamentDecimal = (tournamentIndex + matchDecimal) / tournamentMatch.length;
        const matchProgress = (matchDecimal * 100).toFixed(2);
        const tournamentProgress = (tournamentDecimal * 100).toFixed(2);
        tableHTML += `
            <tr class="trStat">
                <td colspan=5>Time Elapsed:</td> 
                <td colspan=2 class="right">${timeDif}</td>
            </tr>
            <tr class="trStat">
                <td colspan=5>Tournament</td> 
                <td colspan=2 class="right">${tournamentProgress}%</td>
            </tr>
            <tr class="trStat">
                <td colspan=5>Match</td> 
                <td colspan=2 class="right">${matchProgress}%</td>
            </tr>
        `;
    }
    if (tankNames.length > 0) {
        tableHTML += `</tbody></table><button id="btnResetLeaderboard" onclick="resetRanks()">Reset Ranks</button>`;
    } else if (!isTournament) {
        tableHTML += "<br>No leaderboard data has been generated yet.";
    }
    return tableHTML;
}

function toggleVsRows(tankName) {
    const rows = document.querySelectorAll(`tr[data-parent="${tankName}"]`);
    rows.forEach(row => row.style.display = (row.style.display === "none") ? "table-row" : "none");
    const headerRow = document.querySelector(`tr.trHeader[onclick*="'${tankName}'"]`);
    if (headerRow) headerRow.classList.toggle('active');
}

function resetRanks() {
    const confirmed = confirm("Are, you sure you want to reset the ranks. This action can not be undone.");
    if (confirmed) {
        leaderboard = {};
        commitMemory(GLOBAL_STORAGE_KEY, {});
        document.getElementById("divLeaderboard").innerHTML = generateLeaderboardTable();
        hideRanks();
    }
}

function updateLeaderboardWithWHR(data, iterations = 20) {
    const players = Object.keys(data);
    const ratings = {};
    players.forEach(p => ratings[p] = 0);
    for (let iter = 0; iter < iterations; iter++) {
        const gradients = {};
        const hessians = {};
        players.forEach(p => {
            gradients[p] = 0;
            hessians[p] = 0;
        });
        for (const playerA of players) {
            for (const playerB of Object.keys(data[playerA])) {
                if (playerB.startsWith('_') || playerB === 'elo' || !ratings.hasOwnProperty(playerB)) continue;
                const games = data[playerA][playerB];
                const winsA = games.wins;
                const lossesA = games.losses;                
                if (winsA === 0 && lossesA === 0) continue;
                const rA = ratings[playerA];
                const rB = ratings[playerB];
                const expA = Math.exp(rA);
                const expB = Math.exp(rB);
                const probA = expA / (expA + expB);
                const totalGames = winsA + lossesA;
                gradients[playerA] += (winsA - totalGames * probA);
                hessians[playerA] -= (totalGames * probA * (1 - probA));
            }
        }
        players.forEach(p => {
            if (Math.abs(hessians[p]) > 1e-9) {
                const step = gradients[p] / hessians[p];
                ratings[p] -= step * 0.8; 
            }
        });
    }
    players.forEach(p => {
        const whrScore = 1500 + (ratings[p] * (400 / Math.log(10)));
        data[p].whr = parseFloat(whrScore.toFixed(2));
    });

    return data;
}

function calculateElos(a, b, winner) {
    const K_FACTOR = 32;
    const RATING_A = a.elo || 1500;
    const RATING_B = b.elo || 1500;
    const expectedScoreA = 1 / (1 + Math.pow(10, (RATING_B - RATING_A) / 400));
    const expectedScoreB = 1 / (1 + Math.pow(10, (RATING_A - RATING_B) / 400));
    let actualScoreA;
    let actualScoreB;
    if (winner.brain === a.brain) {
        actualScoreA = 1;
        actualScoreB = 0;
    }
    else if (winner.brain === b.brain) {
        actualScoreA = 0;
        actualScoreB = 1;
    }
    else {
        actualScoreA = 0.5;
        actualScoreB = 0.5;
    }
    // Calculate new Elo ratings
    const newEloA = RATING_A + K_FACTOR * (actualScoreA - expectedScoreA);
    const newEloB = RATING_B + K_FACTOR * (actualScoreB - expectedScoreB);
    const elos = {
        a: newEloA,
        b: newEloB
    };
    return elos;
}

document.getElementById("divLeaderboard").innerHTML = generateLeaderboardTable();

