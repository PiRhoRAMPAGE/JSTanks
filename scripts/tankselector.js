let selectedTankA;
let selectedTankB;
let tankFileA;
let tankFileB;
let tanksLoaded = false;

const tankAIs = {};

async function initTankSelectors() {
    await loadTanks();
    const selTankA = document.getElementById("selTankA");
    const selTankB = document.getElementById("selTankB");
    selTankA.addEventListener("change", handleTankAChange);
    selTankB.addEventListener("change", handleTankBChange);
}

function addOption(selectElement, value, text) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    selectElement.appendChild(option);
}

async function loadTanks() {
    const tanks = tankList.sort((a, b) => {
        const aStarts = a.startsWith('_');
        const bStarts = b.startsWith('_');
        if (aStarts && !bStarts) return 1;
        if (!aStarts && bStarts) return -1;
        return a.localeCompare(b);
    });
    const selTankA = document.getElementById("selTankA");
    const selTankB = document.getElementById("selTankB");
    let initTankA = urlParams.get("a") || tanks.find(t => !t.startsWith("_"));
    let initTankB = urlParams.get("b") || tanks.find(t => !t.startsWith("_") && t !== initTankA);
    const loadPromises = tanks.map(tankName => {
        return new Promise((resolve, reject) => {
            const funcName = tankName.replace(/\s+/g, '_');
            const displayName = tankName.charAt(0).toUpperCase() + tankName.slice(1);
            addOption(selTankA, funcName, displayName);
            addOption(selTankB, funcName, displayName);
            const script = document.createElement('script');
            script.src = `./tanks/${tankName}.js`;
            script.onload = () => {
                tankAIs[funcName] = window.main;
                if (tankName === initTankA) {
                    tankFileA = initTankA;
                    selectedTankA = tankAIs[funcName];
                    selTankA.value = funcName;
                }
                if (tankName === initTankB) {
                    tankFileB = initTankB;
                    selectedTankB = tankAIs[funcName];
                    selTankB.value = funcName;
                }
                resolve();
            };
            script.onerror = () => reject(new Error(`Failed to load tank: ${tankName}`));
            document.body.appendChild(script);
        });
    });
    await Promise.all(loadPromises);
}

function handleTankAChange(event) {
    if (event.target.value !== "tournament") {
        tankFileA = event.target.value;
        selectedTankA = tankAIs[event.target.value];
    }
}

function handleTankBChange(event) {
    if (event.target.value !== "tournament") {
        tankFileB = event.target.value;
        selectedTankB = tankAIs[event.target.value];
    }
}

function getTankFileA() {
    return tankFileA;
}

function getTankFileB() {
    return tankFileB;
}

function getSelectedTankA() { 
    if (isTournament) {
        tankFileA = tournamentMatch[tournamentIndex].a;
        selectedTankA = tankAIs[tankFileA];
    }
    return selectedTankA; 
}

function getSelectedTankB() { 
    if (isTournament) {
        tankFileB = tournamentMatch[tournamentIndex].b;
        selectedTankB = tankAIs[tankFileB];
    }
    return selectedTankB; 
}

document.addEventListener("DOMContentLoaded", async () => { 
    await initTankSelectors(); 
    tanksLoaded = true;
});