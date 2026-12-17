const { Pool } = require('pg');

const pool = new Pool({
    host: 'localhost',
    port: 5432,
    database: 'cyberspace_academy',
    user: 'cyberspace_app',
    password: 'Romania072@'
});

module.exports = pool;