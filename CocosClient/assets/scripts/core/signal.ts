/** A list of listeners. */
export class Signal<T = void> {
    private list: ((value: T) => void)[] = [];

    on(fn: (value: T) => void): void {
        if (this.list.indexOf(fn) < 0) this.list.push(fn);
    }

    off(fn: (value: T) => void): void {
        this.list = this.list.filter(f => f !== fn);
    }

    emit(value: T): void {
        for (const fn of this.list.slice()) if (this.list.indexOf(fn) >= 0) fn(value);
    }
}
