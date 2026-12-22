/**
 * Rounds the number to a specified number of decimal places and returns a number.
 * * @param {number} digits - The number of decimal places to round to.
 * @returns {number} The rounded number.
 */
Number.prototype.round = function (digits) {
    return parseFloat(this.toFixed(digits));
}

const lerp = (a, b, lerpFactor) => {
    return a * (1 - lerpFactor) + b * lerpFactor;
};

const clamp = (number, min, max) => {
    return Math.max(min, Math.min(max, number));
};

const getDistance = (x1, y1, x2, y2) => {
    return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
};

const getAngle = (x1, y1, x2, y2) => {
    return Math.atan2(y2 - y1, x2 - x1) * DEGREES;
};

const normalizeAngle = (angleDegrees) => {
    angleDegrees %= 360;
    if (angleDegrees > 180) angleDegrees -= 360;
    if (angleDegrees < -180) angleDegrees += 360;
    return angleDegrees;
};

const dotProduct2D = (x1, y1, x2, y2) => {
    return (x1 * x2) + (y1 * y2);
};

const gausRand = (min, max, flatness) => {
    let a = 0, b = 0;
    while(a === 0) a = Math.random();
    while(b === 0) b = Math.random();    
    a = Math.sqrt(-2.0 * Math.log(a));
    b = Math.cos(2.0 * Math.PI * b);
    const divisor = 1 + (Math.pow(flatness, 2) * 100); 
    let num = (a * b) / divisor + 0.5;
    if (num > 1 || num < 0) return gausRand(min, max, flatness);      
    return min + num * (max - min);
};




class Angle {
    constructor(radians) {
        this._radians = radians;
    }

    static fromDegrees(degrees) {
        return new Angle(degrees * Math.PI / 180.0)
    }

    get degrees() {
        return this._radians * 180.0 / Math.PI;
    }

    get radians() {
        return this._radians;
    }

    div(scalar) {
        return new Angle(this.radians / scalar);
    }

    difference(other) {
        const normalization = Math.PI * 2000;
        let a1 = (this._radians + normalization) % (2.0 * Math.PI);
        let a2 = (other._radians + normalization) % (2.0 * Math.PI);
        if (a1 > Math.PI) a1 -= (2.0 * Math.PI);
        if (a2 > Math.PI) a2 -= (2.0 * Math.PI);
        return new Angle((a2 - a1 + Math.PI) % (2.0 * Math.PI) - Math.PI);
    }

    clamp(min, max) {
        return new Angle(Math.max(min.radians, Math.min(max.radians, this.radians)));
    }
}


class Vector2 {
    constructor(x, y) {
        this._x = x;
        this._y = y;
    }

    polarOffset(speed, angle) {
        return new Vector2(this._x + speed * Math.cos(angle.radians), this._y + speed * Math.sin(angle.radians))
    }

    distanceTo(other) {
        return Math.sqrt((this._x - other._x) ** 2 + (this._y - other._y) ** 2)
    }
}


function getTimeDifference(date1, date2) {
    const diffInMs = Math.abs(date2 - date1);
    const totalSeconds = Math.floor(diffInMs / 1000);
    const totalMinutes = Math.floor(totalSeconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const seconds = totalSeconds % 60;
    const format = (num) => String(num).padStart(2, '0');
    return `${format(hours)}:${format(minutes)}:${format(seconds)}`;
}

function createSeededRng(seed) {
  let state = seed >>> 0; // Ensure unsigned 32-bit integer

  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // 2^32
  };
}

const rawSeed = new URLSearchParams(location.search).get("seed");
const rndSeed = rawSeed !== null && rawSeed.trim() !== ""
  ? Number(rawSeed)
  : Date.now();
Math.random = rawSeed ? createSeededRng(rndSeed) : Math.random;