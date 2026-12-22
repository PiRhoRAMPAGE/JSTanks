/**
 * ReplayManager
 * Handles recording full game states and managing IndexedDB persistence.
 */
class ReplayManager {
    constructor(appId = "JSTanks_GameStates") {
        this.appId = appId;
        this.db = null;
        this.isRecording = false;
        this.currentMatchData = [];
        this.initDB();
    }

    async initDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(`${this.appId}_replays`, 1);
            request.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains("matches")) {
                    db.createObjectStore("matches", { keyPath: "id" });
                }
            };
            request.onsuccess = (e) => {
                this.db = e.target.result;
                resolve();
            };
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Start a new recording session
     */
    startRecording() {
        this.isRecording = true;
        this.currentMatchData = [];
    }

    /**
     * Capture the absolute current state of the arena.
     * We map classes to plain objects to ensure they are serializable.
     */
    recordFrame(iteration, arena) {
        if (!this.isRecording) return;

        const frame = {
            i: iteration,
            t: arena.time,
            // Tanks: Only the visual/state properties
            tanks: arena.tanks.map(t => ({
                x: t.x, y: t.y, 
                ba: t.bodyAim, ga: t.gunAim, ra: t.radarAim,
                e: t.energy, s: t.state, c: t.color,
                idx: t.index, n: t.name, m: t.message,
                sm: t.showMessage, h: t.gunHeat
            })),
            // Missiles
            missiles: arena.missiles.map(m => ({
                x: m.x, y: m.y, s: m.state, e: m.energy,
                sz: m.size, ba: m.bodyAim || 0,
                exS: m.explosionSize || 0
            })),
            // Powerups
            powerups: arena.powerups.map(p => ({
                x: p.x, y: p.y, s: p.state, t: p.type, d: p.duration
            })),
            // Airplanes
            airplanes: arena.airplanes.map(a => ({
                x: a.x, y: a.y, s: a.state, ang: a.angleRad, c: a.color
            }))
        };

        this.currentMatchData.push(frame);
    }

    /**
     * Save the recorded match to the database
     */
    async saveMatch(metadata = {}) {
        this.isRecording = false;
        if (this.currentMatchData.length === 0) return;

        const matchId = `match_${Date.now()}`;
        const entry = {
            id: matchId,
            timestamp: Date.now(),
            frames: this.currentMatchData,
            playerA: metadata.playerA || "Unknown",
            playerB: metadata.playerB || "Unknown",
            winner: metadata.winner || "Draw"
        };

        return new Promise((resolve, reject) => {
            const tx = this.db.transaction("matches", "readwrite");
            const store = tx.objectStore("matches");
            const request = store.add(entry);
            request.onsuccess = () => {
                console.log(`Match saved: ${matchId}`);
                resolve(matchId);
            };
            request.onerror = (e) => reject(e.target.error);
        });
    }

    /**
     * Retrieve all saved matches (metadata only for list)
     */
    async getAllMatches() {
        return new Promise((resolve) => {
            const tx = this.db.transaction("matches", "readonly");
            const store = tx.objectStore("matches");
            const request = store.getAll();
            request.onsuccess = () => {
                // Return without the heavy 'frames' array for the list view
                resolve(request.result.map(m => ({
                    id: m.id,
                    timestamp: m.timestamp,
                    playerA: m.playerA,
                    playerB: m.playerB,
                    winner: m.winner,
                    duration: m.frames.length
                })));
            };
        });
    }

    /**
     * Playback a specific match
     */
    async getMatchData(matchId) {
        return new Promise((resolve) => {
            const tx = this.db.transaction("matches", "readonly");
            const store = tx.objectStore("matches");
            const request = store.get(matchId);
            request.onsuccess = () => resolve(request.result);
        });
    }
}
