class RNG {
    constructor(initialSeed) {
        this.seed = (initialSeed !== undefined) ? initialSeed : this.generateEntropy();
    }

    generateEntropy() {
        const start = performance.now();
        let x = 0;
        for(let i = 0; i < 1e7; i++) { x += Math.sqrt(i + Math.random() * 1000); } 
        const delta = performance.now() - start;
        return (Math.floor(delta * 0xFFFFFFFF) >>> 0);
    }

    float(seed = this.seed) {
        const rnd = (seed) ? 0 : Math.round(Math.random() * 4294967296);
        this.seed = (Math.imul(seed + rnd, 1664525) + 1013904223) >>> 0;        
        return this.seed / 4294967296;
    }

    range(min, max, seed = this.seed) {
        return min + (max - min) * this.float(seed);
    }
}