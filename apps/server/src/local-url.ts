/*
 * El único sitio donde se escriben direcciones http: las de este mismo
 * servidor. El test de punto único lo comprueba (fuera de aquí y del
 * guardián, ninguna dirección http).
 */

/**
 * El origen que manda un navegador que abrió la aplicación en ese host
 * («127.0.0.1:4317»): https en modo red, http solo en este equipo.
 */
export const originOf = (host: string, secure = false): string => (secure ? `https://${host}` : `http://${host}`);

/** La dirección que se abre en el navegador. */
export const appUrl = (host: string, port: number, secure = false): string => `${originOf(`${host}:${port}`, secure)}/`;
