const express = require("express");
const fs = require("fs");
const path = require("path");

const obGlobal = {
    obErori: null
};

const server = express();

console.log("__dirname:", __dirname);
console.log("__filename:", __filename);
console.log("process.cwd():", process.cwd());

// Configurare EJS
server.set("view engine", "ejs");
server.set("views", path.join(__dirname, "views"));

// Verificarea lungimii URL-ului
server.use(function (req, res, next) {
    if (req.originalUrl.length > 2048) {
        return afisareEroare(res, 414);
    }

    next();
});

// Verificarea metodelor HTTP permise
server.use(function (req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") {
        res.set("Allow", "GET, HEAD");
        return afisareEroare(res, 405);
    }

    next();
});

// Interzicerea accesului direct la fisierele EJS
server.use(function (req, res, next) {
    if (/\.ejs$/i.test(req.path)) {
        return afisareEroare(res, 400);
    }

    next();
});

// Interzicerea accesului la directoarele din resurse
server.use("/resurse", function (req, res, next) {
    const cale = path.join(__dirname, "resurse", req.path);

    if (fs.existsSync(cale) && fs.statSync(cale).isDirectory()) {
        return afisareEroare(res, 403);
    }

    next();
});

// Configurarea resurselor statice
server.use(
    "/resurse",
    express.static(path.join(__dirname, "resurse"))
);

// Verificarea fisierului JSON de erori
function verificaErori() {
    const caleFisier = path.join(__dirname, "erori.json");

    // Verificarea existentei fisierului
    if (!fs.existsSync(caleFisier)) {
        console.error(
            `[EROARE CONFIGURARE] Fisierul erori.json nu exista la calea "${caleFisier}". Creati sau restaurati fisierul.`
        );

        process.exit(1);
    }

    const continut = fs.readFileSync(caleFisier, "utf-8");
    let dateErori;

    // Verificarea sintaxei JSON
    try {
        dateErori = JSON.parse(continut);
    } catch (eroare) {
        console.error(
            `[EROARE CONFIGURARE] Fisierul erori.json are o sintaxa invalida: ${eroare.message}`
        );

        process.exit(1);
    }

    let configuratieValida = true;

    // Verificarea proprietatilor obligatorii
    const proprietatiObligatorii = [
        "info_erori",
        "cale_baza",
        "eroare_default"
    ];

    for (let proprietate of proprietatiObligatorii) {
        if (!Object.hasOwn(dateErori, proprietate)) {
            console.error(
                `[EROARE CONFIGURARE] Lipseste proprietatea obligatorie "${proprietate}" din fisierul erori.json. Adaugati aceasta proprietate.`
            );

            configuratieValida = false;
        }
    }

    // Verificarea proprietatilor erorii default
    if (dateErori.eroare_default &&
        typeof dateErori.eroare_default === "object") {

        const proprietatiDefault = [
            "titlu",
            "text",
            "imagine"
        ];

        for (let proprietate of proprietatiDefault) {
            if (!Object.hasOwn(dateErori.eroare_default, proprietate)) {
                console.error(
                    `[EROARE CONFIGURARE] Lipseste proprietatea "${proprietate}" din obiectul "eroare_default". Adaugati proprietatea in erori.json.`
                );

                configuratieValida = false;
            }
        }
    }

    // Verificarea existentei folderului cu imagini
    if (typeof dateErori.cale_baza === "string") {
        const caleFolder = path.join(
            __dirname,
            dateErori.cale_baza
        );

        if (!fs.existsSync(caleFolder) ||
            !fs.statSync(caleFolder).isDirectory()) {

            console.error(
                `[EROARE CONFIGURARE] Folderul imaginilor pentru erori nu exista sau nu este un director valid: "${caleFolder}". Verificati proprietatea "cale_baza" din erori.json.`
            );

            configuratieValida = false;
        }
    }

    // Verificarea existentei imaginilor pentru erori
    if (typeof dateErori.cale_baza === "string") {
        const toateErorile = [
            dateErori.eroare_default,
            ...(Array.isArray(dateErori.info_erori)
                ? dateErori.info_erori : [])
        ];

        for (let eroare of toateErorile) {
            if (eroare && typeof eroare.imagine === "string") {
                const caleImagine = path.join(
                    __dirname,
                    dateErori.cale_baza,
                    eroare.imagine
                );

                if (!fs.existsSync(caleImagine) ||
                    !fs.statSync(caleImagine).isFile()) {

                    console.error(
                        `[EROARE CONFIGURARE] Imaginea "${eroare.imagine}" asociata erorii "${eroare.identificator ?? "default"}" nu exista sau nu este un fisier valid. Calea verificata: "${caleImagine}". Verificati fisierul erori.json si directorul de imagini.`
                    );

                    configuratieValida = false;
                }
            }
        }
    }

    // Verificarea proprietatilor duplicate direct in textul JSON
    const tokenuri = continut.match(
        /"(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|[{}\[\]]/g
    ) || [];

    const stiva = [];

    for (const token of tokenuri) {
        if (token === "{") {
            stiva.push(new Set());
        } else if (token === "[") {
            stiva.push(null);
        } else if (token === "}" || token === "]") {
            stiva.pop();
        } else if (token.endsWith(":")) {
            const proprietate = JSON.parse(
                token.slice(0, -1).trim()
            );

            const obiectCurent = stiva[stiva.length - 1];

            if (obiectCurent instanceof Set) {
                if (obiectCurent.has(proprietate)) {
                    console.error(
                        `[EROARE CONFIGURARE] Proprietatea "${proprietate}" apare de mai multe ori in acelasi obiect din fisierul erori.json. Eliminati proprietatea duplicata.`
                    );

                    configuratieValida = false;
                }

                obiectCurent.add(proprietate);
            }
        }
    }

    // Verificarea identificatorilor duplicati
    if (Array.isArray(dateErori.info_erori)) {
        const grupuriErori = new Map();

        for (const eroare of dateErori.info_erori) {
            const identificator = eroare.identificator;

            if (!grupuriErori.has(identificator)) {
                grupuriErori.set(identificator, []);
            }

            grupuriErori.get(identificator).push(eroare);
        }

        for (const [identificator, erori] of grupuriErori) {
            if (erori.length > 1) {
                console.error(
                    `[EROARE CONFIGURARE] Identificatorul ${identificator} apare de ${erori.length} ori in vectorul info_erori.`
                );

                for (const eroare of erori) {
                    const { identificator, ...proprietati } = eroare;

                    console.error(
                        JSON.stringify(proprietati, null, 4)
                    );
                }

                configuratieValida = false;
            }
        }
    }

    if (!configuratieValida) {
        console.error(
            "[EROARE CONFIGURARE] Remediati problemele din erori.json inainte de pornirea serverului."
        );

        process.exit(1);
    }
}

// Initializarea obiectului global de erori
function initErori() {
    const continut = fs.readFileSync(
        path.join(__dirname, "erori.json"),
        "utf-8"
    );

    obGlobal.obErori = JSON.parse(continut);

    const caleBaza = obGlobal.obErori.cale_baza;

    obGlobal.obErori.eroare_default.imagine =
        path.posix.join(
            caleBaza,
            obGlobal.obErori.eroare_default.imagine
        );

    for (let eroare of obGlobal.obErori.info_erori) {
        eroare.imagine = path.posix.join(
            caleBaza,
            eroare.imagine
        );
    }
}

// Verificarea si initializarea erorilor
verificaErori();
initErori();

// Functie generala pentru afisarea erorilor
function afisareEroare(res, identificator, titlu, text, imagine) {
    const eroare = obGlobal.obErori.info_erori.find(
        function (element) {
            return element.identificator === identificator;
        }
    );

    const dateEroare = eroare || obGlobal.obErori.eroare_default;

    const codStatus = eroare
        ? (eroare.status ? eroare.identificator : 200)
        : 500;

    res.status(codStatus).render("pagini/eroare", {
        titlu: titlu ?? dateEroare.titlu,
        text: text ?? dateEroare.text,
        imagine: imagine ?? dateEroare.imagine
    });
}

// Rutele paginii principale
server.get(["/", "/index", "/home"], function (req, res) {
    res.render("pagini/index");
});

// Ruta pentru favicon
server.get("/favicon.ico", function (req, res) {
    res.sendFile(
        path.join(__dirname, "resurse", "ico", "favicon.ico")
    );
});

// Ruta generala pentru randarea paginilor
server.get("/*pagina", function (req, res) {
    const pagina = req.params.pagina.join("/");

    if (!/^[\p{L}\p{N}_-]+$/u.test(pagina)) {
        return afisareEroare(res, 404);
    }

    res.render(
        path.join("pagini", pagina),
        function (eroare, rezultatRandare) {
            if (eroare) {
                if (eroare.message.startsWith("Failed to lookup view")) {
                    afisareEroare(res, 404);
                } else {
                    console.error(eroare);
                    afisareEroare(res);
                }
            } else {
                res.send(rezultatRandare);
            }
        }
    );
});

// Crearea automata a folderelor aplicatiei
const vect_foldere = [
    "temp",
    "logs",
    "backup",
    "fisiere_uploadate"
];

for (let folder of vect_foldere) {
    const caleFolder = path.join(__dirname, folder);

    if (!fs.existsSync(caleFolder)) {
        fs.mkdirSync(caleFolder);
    }
}

// Pornirea serverului
const port = 8080;

server.listen(port, function () {
    console.log("Serverul ruleaza pe portul " + port);
});