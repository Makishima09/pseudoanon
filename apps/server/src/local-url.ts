/*
 * El único sitio donde se escriben direcciones http: las de este mismo
 * servidor. El test de punto único lo comprueba (fuera de aquí y del
 * guardián, ninguna dirección http).
 */

/** El origen que manda un navegador que abrió la aplicación en ese host («127.0.0.1:4317»). */
export const originOf = (host: string): string => `http://${host}`;

/** La dirección que se abre en el navegador. */
export const appUrl = (host: string, port: number): string => `${originOf(`${host}:${port}`)}/`;
