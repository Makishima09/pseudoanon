# La cajita: pseudoanon para toda la oficina

Un mini servidor conectado a la red de la oficina, siempre encendido, al que
cada persona entra desde su navegador con el código de acceso. Los datos
(ajustes, registro de clientes y registro de envíos) se quedan en la cajita.

## Qué hace falta

- Un mini PC con Linux (por ejemplo, Debian o Ubuntu Server) o Windows, con
  4 GB de RAM y 10 GB de disco. No necesita pantalla.
- Conexión por cable a la red de la oficina y salida a internet (solo para
  llamar a la IA).
- Node.js 22 o más nuevo, `pnpm` (`corepack enable`) y `git`.
- Una IP fija en la red de la oficina (reservada en el router) o un nombre en
  la red, para que la dirección no cambie.

## Instalar

```sh
git clone <repositorio> pseudoanon
cd pseudoanon
pnpm install
pnpm build
```

## Primer arranque y ajustes

La primera vez arranca solo para la propia cajita (escucha en `127.0.0.1`), y
los ajustes solo se pueden tocar desde ella o con el código de acceso. Como la
cajita no tiene pantalla, se configura desde otro equipo con un túnel SSH, que
para pseudoanon cuenta como «la propia cajita»:

```sh
# En la cajita:
PSEUDOANON_NO_OPEN=1 node apps/server/dist/main.js

# En el portátil de quien la instala (Windows 10 y 11 ya traen ssh):
ssh -L 4317:127.0.0.1:4317 usuario@ip-de-la-cajita
```

Con el túnel abierto, en el portátil: **http://127.0.0.1:4317/** → Ajustes:

1. La clave de Anthropic y, si hace falta, el modelo.
2. Red → «Los equipos de la red de la oficina, con código de acceso» y un
   código: mejor «Generar un código seguro» (16 caracteres); si lo escribes
   tú, al menos 10. Guárdalo en lugar seguro y dáselo a la oficina. Si lo
   cambias, todos los equipos tienen que volver a entrar.
3. Clientes → importar el CSV del programa de la asesoría.

Después, reinicia pseudoanon en la cajita: ya escucha en la red, **cifrado
(https)**. La primera vez crea un certificado propio en `data/tls/` y la
consola escribe la dirección (por ejemplo, `https://192.168.1.20:4317/`) y la
**huella SHA-256** del certificado. La huella también sale en Ajustes → Red.

Cada equipo de la oficina entra con esa dirección. Como el certificado no lo
firma ninguna autoridad, el navegador avisa la primera vez («la conexión no es
privada»). Antes de aceptarlo, abre los detalles del certificado en el
navegador y comprueba que su huella SHA-256 es la de la cajita (apúntala en
papel junto a la cajita). Si coincide, acepta y entra con el código. Si un día
el navegador vuelve a avisar y la huella es otra, no entres: alguien puede
estar en medio.

La huella no cambia mientras exista `data/tls/`. Si cambia la IP de la cajita,
el certificado sigue siendo el mismo (el aviso del navegador no cambia).

## Que arranque solo (Linux, systemd)

`/etc/systemd/system/pseudoanon.service`:

```ini
[Unit]
Description=pseudoanon
After=network-online.target
Wants=network-online.target

[Service]
User=pseudoanon
WorkingDirectory=/opt/pseudoanon
Environment=PSEUDOANON_NO_OPEN=1
ExecStart=/usr/bin/node apps/server/dist/main.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now pseudoanon
```

En Windows, lo equivalente es una tarea programada «al iniciar el equipo» que
ejecute `node apps\server\dist\main.js` en la carpeta de pseudoanon, con
`PSEUDOANON_NO_OPEN=1`.

## Cuidados

- **Cortafuegos:** abre el puerto 4317 solo hacia la red de la oficina, nunca
  hacia internet. El https de la oficina usa un certificado propio, pensado
  para la red interna: no lo expongas fuera.
- **Copia de seguridad:** la carpeta `data/` (lleva la clave de Anthropic, el
  registro de clientes y la clave del certificado: guárdala cifrada). Si se
  pierde `data/tls/`, se crea otro certificado con otra huella y hay que
  volver a comprobarla en cada equipo.
- **Actualizar:** `git pull && pnpm install && pnpm build` y reiniciar el
  servicio.
- **Cambiar el código de acceso:** Ajustes → Red, escribir otro y guardar.
