/*
*      __                      __  ___
*     / /   ____  ____  ____ _/  |/  /__  ____ ___  ____  _______  __
*    / /   / __ `/ __ `/ __ `/ /|_/ / _ \/ __ `__ \/ __ \/ ___/ / / /
*   / /___/ /_/ / / / / /_/ / /  / /  __/ / / / / / /_/ / /  / /_/ /
*  /_____/\____/_/ /_/\__, /_/  /_/\___/_/ /_/ /_/\____/_/   \__, /
*                     /____/                                 /____/
*
*  cavira oss (c) 2026  -  nullure (c) 2026
*  ----------------------------------------------------------
*  file  : src/stores/errors.ts
*  usage : implements the LongMemory store error component
*/


export class store_error extends Error {
    readonly operation: string;
    constructor(operation: string, message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = 'store_error';
        this.operation = operation;
    }
}

export const to_store_error = (error: unknown, operation: string): store_error =>
    error instanceof store_error ? error : new store_error(operation, error instanceof Error ? error.message : String(error), { cause: error });

// Wraps a store instance so every method failure surfaces as a typed store_error,
// letting callers distinguish infrastructure failures from permission denials.
export const as_store_error_boundary = <T extends object>(target: T): T => new Proxy(target, {
    get(object, property) {
        const value = Reflect.get(object, property);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
            try {
                const result = Reflect.apply(value, object, args);
                return result instanceof Promise
                    ? result.catch((error: unknown) => { throw to_store_error(error, String(property)); })
                    : result;
            } catch (error) {
                throw to_store_error(error, String(property));
            }
        };
    },
});
