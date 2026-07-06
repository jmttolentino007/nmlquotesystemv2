import * as fs from 'fs';

const content = fs.readFileSync('public/js/config.js', 'utf8');
const urlMatch = content.match(/SUPABASE_URL\s*=\s*'([^']+)'/);
const keyMatch = content.match(/SUPABASE_ANON_KEY\s*=\s*'([^']+)'/);

if (!urlMatch || !keyMatch) {
    console.error("Could not parse config.js");
    process.exit(1);
}

const supabaseUrl = urlMatch[1];
const anonKey = keyMatch[1];

async function run() {
    try {
        const res = await fetch(`${supabaseUrl}/rest/v1/staff_config?select=*`, {
            headers: {
                'apikey': anonKey,
                'Authorization': `Bearer ${anonKey}`
            }
        });
        const data = await res.json();
        console.log("staff_config data:", JSON.stringify(data, null, 2));
    } catch (e) {
        console.error(e);
    }
}

run();
