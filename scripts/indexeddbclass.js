class IndexedDBManager {
    constructor(dbName = 'JSTanks', storeName = 'default-store') {
        this.dbName = dbName;
        this.storeName = storeName;
        this.db = null;
        this.data = {};
        this.isReady = false;
    }

    async init() {
        const db = await this._getDB();
        const store = await this._getStore('readonly');        
        return new Promise((resolve) => {
            const request = store.getAll();
            const keyRequest = store.getAllKeys();             
            request.onsuccess = () => {
                keyRequest.onsuccess = () => {
                    keyRequest.result.forEach((key, i) => {
                        this.data[key] = request.result[i];
                    });
                    this.isReady = true;
                    resolve();
                };
            };
        });
    }

    async _getDB() {
        if (this.db) return this.db;
        return new Promise((resolve) => {
            const request = indexedDB.open(this.dbName, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(this.storeName);
            request.onsuccess = () => { this.db = request.result; resolve(this.db); };
        });
    }

    async _getStore(mode) {
        const db = await this._getDB();
        return db.transaction(this.storeName, mode).objectStore(this.storeName);
    }


    set(key, value) {
        this.data[key] = value;
        this._getStore('readwrite').then(store => store.put(value, key));
    }

    get(key) {
        return this.data[key];
    }

    delete(key) {
        delete this.data[key];
        this._getStore('readwrite').then(store => store.delete(key));
    }

    clear() {
        this.data = {};
        this._getStore('readwrite').then(store => store.clear());
    }
}