import type { ClientRecord } from "@pseudoanon/guard";

/*
 * El registro de clientes se importa de un CSV, como lo exporta Excel o el
 * programa de la asesoría: con comas, punto y coma o tabuladores, con BOM o
 * sin él. La primera fila son los nombres de las columnas.
 */

export const MAX_CLIENTS = 20_000;

/** Lee un CSV: comillas dobles, comillas escapadas («""») y saltos de línea dentro de un campo. */
export const parseCsv = (input: string): string[][] => {
  const text = input.replace(/^\uFEFF/, "");
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delimiter = [";", "\t", ","].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  rows.push(row);
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
};

/** Una cabecera, comparable: minúsculas, sin tildes ni signos. */
const headerKey = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

type Field = "name" | "surnames" | "firstSurname" | "secondSurname" | "taxId" | "email" | "phone" | "aliases";

const HEADERS: Readonly<Record<Field, readonly string[]>> = {
  name: ["nombre", "razonsocial", "nombrerazonsocial", "nombreorazonsocial", "cliente", "denominacion", "name"],
  // Si los apellidos van en otra columna, se juntan con el nombre.
  surnames: ["apellidos", "apellido", "surname", "surnames", "lastname"],
  firstSurname: ["primerapellido", "apellido1", "1apellido"],
  secondSurname: ["segundoapellido", "apellido2", "2apellido"],
  taxId: ["nif", "cif", "nifcif", "dni", "nie", "dninie", "dninif", "taxid"],
  email: ["correo", "email", "mail", "correoelectronico", "emails"],
  phone: ["telefono", "tel", "movil", "telefonomovil", "phone", "telefonos"],
  aliases: ["alias", "aliases", "otrosnombres", "nombrecomercial"],
};

export class CsvError extends Error {}

/**
 * Los clientes de un CSV. Los alias van en una columna, separados por «|» o
 * «;». Si los apellidos van aparte («Apellidos», o «Primer apellido» y
 * «Segundo apellido»), se juntan con el nombre. Una fila sin nombre ni NIF se
 * salta (y se cuenta).
 */
export const clientsFromCsv = (input: string): { clients: ClientRecord[]; skipped: number } => {
  const rows = parseCsv(input);
  const [header, ...data] = rows;
  if (header === undefined) throw new CsvError("El CSV está vacío.");
  const column = (field: Field): number => header.findIndex((h) => HEADERS[field].includes(headerKey(h)));
  const index = {
    name: column("name"),
    surnames: column("surnames"),
    firstSurname: column("firstSurname"),
    secondSurname: column("secondSurname"),
    taxId: column("taxId"),
    email: column("email"),
    phone: column("phone"),
    aliases: column("aliases"),
  };
  if (index.name < 0) throw new CsvError("El CSV necesita una columna «nombre» (o «razón social») en la primera fila.");
  if (data.length > MAX_CLIENTS) throw new CsvError("El CSV tiene más de 20.000 clientes; divídelo en varios.");
  const cell = (row: string[], i: number): string => (i < 0 ? "" : (row[i] ?? "").trim());
  const clients: ClientRecord[] = [];
  let skipped = 0;
  for (const row of data) {
    const client: ClientRecord = {
      name: [cell(row, index.name), cell(row, index.surnames), cell(row, index.firstSurname), cell(row, index.secondSurname)]
        .filter((part) => part !== "")
        .join(" "),
      taxId: cell(row, index.taxId),
      email: cell(row, index.email),
      phone: cell(row, index.phone),
      aliases: cell(row, index.aliases)
        .split(/[|;]/)
        .map((a) => a.trim())
        .filter((a) => a !== ""),
    };
    if (client.name === "" && client.taxId === "") skipped++;
    else clients.push(client);
  }
  return { clients, skipped };
};
