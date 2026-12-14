package midway;

import skadistats.clarity.event.Insert;
import skadistats.clarity.model.CombatLogEntry;
import skadistats.clarity.model.Entity;
import skadistats.clarity.model.FieldPath;
import skadistats.clarity.model.GameEvent;
import skadistats.clarity.model.StringTable;
import skadistats.clarity.processor.entities.Entities;
import skadistats.clarity.processor.entities.OnEntityCreated;
import skadistats.clarity.processor.entities.OnEntityPropertyChanged;
import skadistats.clarity.processor.entities.UsesEntities;
import skadistats.clarity.processor.gameevents.OnCombatLogEntry;
import skadistats.clarity.processor.gameevents.OnGameEvent;
import skadistats.clarity.processor.runner.Context;
import skadistats.clarity.processor.runner.SimpleRunner;
import skadistats.clarity.processor.stringtables.StringTables;
import skadistats.clarity.processor.stringtables.UsesStringTable;
import skadistats.clarity.source.InputStreamSource;
import skadistats.clarity.source.MappedFileSource;
import skadistats.clarity.source.Source;
import skadistats.clarity.wire.dota.common.proto.DOTACombatLog.DOTA_COMBATLOG_TYPES;

import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Pattern;

/**
 * Dumps what a Midway of Madness replay holds into one JSON object on stdout:
 * hero deaths with map positions, purchases, souvenirs and other items each hero owns at the end,
 * abilities, modifiers, NPC deaths, game events and changes to event-related game-rules fields.
 *
 * Usage: java -jar replay-dump.jar match.dem > match.json
 *
 * The event's own data layout is not documented, so the dump is deliberately broad: the "schema"
 * section lists every field of the first entity of each event-related class, so later versions of
 * the aggregation can pick out exactly the fields that matter.
 */
@UsesEntities
@UsesStringTable("EntityNames")
public class ReplayDump {

    static final Pattern EVENT_CLASS = Pattern.compile("(?i).*(carnival|relic|souvenir|augment|midway).*");
    static final Pattern RULES_FIELD = Pattern.compile("(?i).*(carnival|round|stage|difficulty|ascension|wave|relic|souvenir|augment|event).*");
    static final Pattern OWNED_FIELD = Pattern.compile("(?i).*(level|charges|augment|carnival|relic|tier|rarity|upgrade|quality).*");
    static final int INVALID_HANDLE = 0xFFFFFF;

    @Insert private Context ctx;
    @Insert private Entities entities;
    @Insert private StringTables stringTables;

    final Map<String, Integer> classCounts = new TreeMap<>();
    final Map<String, String> schema = new TreeMap<>(); // class -> JSON object of field values
    final List<String> deaths = new ArrayList<>();
    final List<String> purchases = new ArrayList<>();
    final Map<String, Map<String, Float>> modifiers = new TreeMap<>(); // hero -> modifier -> first time
    final Map<String, float[]> npcDeaths = new TreeMap<>(); // unit -> [count, first, last]
    final Map<String, Integer> gameEventCounts = new TreeMap<>();
    final Map<String, List<String>> gameEventSamples = new TreeMap<>();
    final List<String> rules = new ArrayList<>();
    final Map<String, Integer> heroHandles = new HashMap<>(); // npc_dota_hero_x -> first entity handle
    float lastGameTime = 0;

    // ---------- helpers ----------

    String entityName(Entity e) {
        try {
            if (e == null || !e.hasProperty("m_pEntity.m_nameStringTableIndex")) return null;
            int idx = e.getProperty("m_pEntity.m_nameStringTableIndex");
            StringTable t = stringTables.forName("EntityNames");
            return t != null && idx >= 0 && t.hasIndex(idx) ? t.getNameByIndex(idx) : null;
        } catch (RuntimeException ex) {
            return null;
        }
    }

    static String esc(Object o) {
        if (o == null) return "null";
        if (o instanceof Number || o instanceof Boolean) {
            String s = String.valueOf(o);
            return s.equals("NaN") || s.contains("Infinity") ? "null" : s;
        }
        String s = String.valueOf(o);
        if (s.length() > 300) s = s.substring(0, 300);
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            switch (c) {
                case '"' -> b.append("\\\"");
                case '\\' -> b.append("\\\\");
                case '\n' -> b.append("\\n");
                case '\r' -> b.append("\\r");
                case '\t' -> b.append("\\t");
                default -> {
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
                }
            }
        }
        return b.append('"').toString();
    }

    float[] position(Entity e) {
        try {
            if (e == null || !e.hasProperty("CBodyComponent.m_cellX")) return null;
            int cx = e.getProperty("CBodyComponent.m_cellX");
            int cy = e.getProperty("CBodyComponent.m_cellY");
            float vx = e.getProperty("CBodyComponent.m_vecX");
            float vy = e.getProperty("CBodyComponent.m_vecY");
            return new float[] {cx * 128 + vx - 16384, cy * 128 + vy - 16384};
        } catch (RuntimeException ex) {
            return null;
        }
    }

    String fields(Entity e, Pattern filter, int limit) {
        StringBuilder b = new StringBuilder("{");
        int n = 0;
        Iterator<FieldPath> it = e.getState().fieldPathIterator();
        while (it.hasNext() && n < limit) {
            FieldPath fp = it.next();
            String name = e.getNameForFieldPath(fp);
            if (filter != null && !filter.matcher(name).matches()) continue;
            Object v;
            try {
                v = e.getPropertyForFieldPath(fp);
            } catch (RuntimeException ex) {
                continue;
            }
            if (n++ > 0) b.append(',');
            b.append(esc(name)).append(':').append(esc(v));
        }
        return b.append('}').toString();
    }

    float replayTime() {
        return ctx.getTick() * ctx.getMillisPerTick() / 1000f;
    }

    // ---------- listeners ----------

    @OnEntityCreated
    public void onCreated(Entity e) {
        String cls = e.getDtClass().getDtName();
        classCounts.merge(cls, 1, Integer::sum);
        if (EVENT_CLASS.matcher(cls).matches() && !schema.containsKey(cls)) schema.put(cls, fields(e, null, 2000));
        if (cls.startsWith("CDOTA_Unit_Hero_")) {
            String name = entityName(e);
            if (name != null) heroHandles.putIfAbsent(name, e.getHandle());
        }
    }

    @OnEntityPropertyChanged(classPattern = "CDOTAGamerulesProxy", propertyPattern = ".*")
    public void onRules(Entity e, FieldPath fp) {
        if (rules.size() >= 5000) return;
        String name = e.getNameForFieldPath(fp);
        if (!RULES_FIELD.matcher(name).matches()) return;
        Object v;
        try {
            v = e.getPropertyForFieldPath(fp);
        } catch (RuntimeException ex) {
            return;
        }
        rules.add("[" + esc(lastGameTime) + "," + esc(name) + "," + esc(v) + "]");
    }

    static final Pattern MODE_FIELD = Pattern.compile("m_nCurrentRoundNumber|m_eCurrentGameState|m_vecPlayerData\\.\\d+\\.m_nLivesPuchased");

    /** Round number, game state, round score and lives bought, as they change during the run. */
    @OnEntityPropertyChanged(classPattern = "CDOTA_DarkCarnival_GameMode", propertyPattern = ".*")
    public void onMode(Entity e, FieldPath fp) {
        if (rules.size() >= 5000) return;
        String name = e.getNameForFieldPath(fp);
        if (!MODE_FIELD.matcher(name).matches()) return;
        Object v;
        try {
            v = e.getPropertyForFieldPath(fp);
        } catch (RuntimeException ex) {
            return;
        }
        rules.add("[" + esc(lastGameTime) + "," + esc(name) + "," + esc(v) + "]");
    }

    @OnGameEvent
    public void onGameEvent(GameEvent ev) {
        String name = ev.getName();
        gameEventCounts.merge(name, 1, Integer::sum);
        List<String> s = gameEventSamples.computeIfAbsent(name, k -> new ArrayList<>());
        if (s.size() < 3) s.add(esc(ev.toString()));
    }

    @OnCombatLogEntry
    public void onCombatLog(CombatLogEntry c) {
        DOTA_COMBATLOG_TYPES type = c.getType();
        float t = c.getTimestamp();
        if (t > lastGameTime) lastGameTime = t;
        switch (type) {
            case DOTA_COMBATLOG_DEATH -> {
                String target = c.getTargetName();
                if (target == null) return;
                if (c.isTargetHero() && !c.isTargetIllusion()) {
                    Integer h = heroHandles.get(target);
                    float[] p = h == null ? null : position(entities.getByHandle(h));
                    if (p == null) p = new float[] {c.getLocationX(), c.getLocationY()};
                    deaths.add("{\"t\":" + esc(t) + ",\"hero\":" + esc(target) + ",\"by\":" + esc(c.getAttackerName())
                        + ",\"with\":" + esc(c.getInflictorName()) + ",\"x\":" + Math.round(p[0]) + ",\"y\":" + Math.round(p[1]) + "}");
                } else if (!target.startsWith("npc_dota_hero_")) {
                    float[] v = npcDeaths.computeIfAbsent(target, k -> new float[] {0, t, t});
                    v[0]++;
                    v[2] = t;
                }
            }
            case DOTA_COMBATLOG_PURCHASE -> {
                if (purchases.size() < 3000)
                    purchases.add("[" + esc(t) + "," + esc(c.getTargetName()) + "," + esc(c.getValueName()) + "]");
            }
            case DOTA_COMBATLOG_MODIFIER_ADD -> {
                String target = c.getTargetName();
                if (target == null || !target.startsWith("npc_dota_hero_") || c.isTargetIllusion()) return;
                String mod = c.getInflictorName();
                if (mod == null) return;
                Map<String, Float> m = modifiers.computeIfAbsent(target, k -> new TreeMap<>());
                if (m.size() < 500) m.putIfAbsent(mod, t);
            }
            default -> {
            }
        }
    }

    // ---------- output ----------

    static final Pattern ITEM_FIELD = Pattern.compile("m_iLevel|m_flPurchaseTime|m_iCurrentCharges");

    /** Items belong to a player id (m_iPlayerOwnerID); abilities are listed on the hero (m_vecAbilities). */
    String owned(Entity hero) {
        StringBuilder items = new StringBuilder("[");
        StringBuilder abilities = new StringBuilder("[");
        Integer pid = hero.hasProperty("m_iPlayerID") ? hero.getProperty("m_iPlayerID") : null;
        if (pid != null) {
            entities.stream().forEach(e -> {
                if (!e.getDtClass().getDtName().startsWith("CDOTA_Item")) return;
                try {
                    if (!e.hasProperty("m_iPlayerOwnerID") || !pid.equals(e.getProperty("m_iPlayerOwnerID"))) return;
                } catch (RuntimeException ex) {
                    return;
                }
                if (items.length() > 1) items.append(',');
                items.append("{\"name\":").append(esc(entityName(e))).append(",\"fields\":").append(fields(e, ITEM_FIELD, 5)).append('}');
            });
        }
        Iterator<FieldPath> it = hero.getState().fieldPathIterator();
        while (it.hasNext()) {
            FieldPath fp = it.next();
            if (!hero.getNameForFieldPath(fp).startsWith("m_vecAbilities.")) continue;
            Object h = hero.getPropertyForFieldPath(fp);
            if (!(h instanceof Integer handle) || handle == INVALID_HANDLE) continue;
            Entity a = entities.getByHandle(handle);
            if (a == null) continue;
            if (abilities.length() > 1) abilities.append(',');
            int level = a.hasProperty("m_iLevel") ? (Integer) a.getProperty("m_iLevel") : 0;
            abilities.append("{\"name\":").append(esc(entityName(a))).append(",\"level\":").append(level).append('}');
        }
        return "\"items\":" + items.append(']') + ",\"abilities\":" + abilities.append(']');
    }

    void write(PrintStream out) {
        StringBuilder b = new StringBuilder("{");
        b.append("\"build\":").append(ctx.getBuildNumber());
        b.append(",\"gameTime\":").append(esc(lastGameTime));
        b.append(",\"replayTime\":").append(esc(replayTime()));
        b.append(",\"heroes\":[");
        int i = 0;
        for (Map.Entry<String, Integer> h : heroHandles.entrySet()) {
            Entity e = entities.getByHandle(h.getValue());
            if (i++ > 0) b.append(',');
            b.append("{\"hero\":").append(esc(h.getKey()));
            if (e != null) {
                b.append(',').append(owned(e));
                b.append(",\"fields\":").append(fields(e, OWNED_FIELD, 60));
            }
            b.append('}');
        }
        b.append("],\"deaths\":[").append(String.join(",", deaths)).append(']');
        b.append(",\"purchases\":[").append(String.join(",", purchases)).append(']');
        b.append(",\"modifiers\":{");
        i = 0;
        for (Map.Entry<String, Map<String, Float>> m : modifiers.entrySet()) {
            if (i++ > 0) b.append(',');
            b.append(esc(m.getKey())).append(":{");
            int j = 0;
            for (Map.Entry<String, Float> x : m.getValue().entrySet()) {
                if (j++ > 0) b.append(',');
                b.append(esc(x.getKey())).append(':').append(esc(x.getValue()));
            }
            b.append('}');
        }
        b.append("},\"npcDeaths\":{");
        i = 0;
        for (Map.Entry<String, float[]> n : npcDeaths.entrySet()) {
            if (i++ > 0) b.append(',');
            float[] v = n.getValue();
            b.append(esc(n.getKey())).append(":[").append(Math.round(v[0])).append(',').append(esc(v[1])).append(',').append(esc(v[2])).append(']');
        }
        b.append("},\"gameEvents\":{");
        i = 0;
        for (Map.Entry<String, Integer> g : gameEventCounts.entrySet()) {
            if (i++ > 0) b.append(',');
            b.append(esc(g.getKey())).append(":{\"n\":").append(g.getValue()).append(",\"samples\":[")
                .append(String.join(",", gameEventSamples.getOrDefault(g.getKey(), List.of()))).append("]}");
        }
        b.append("},\"rules\":[").append(String.join(",", rules)).append(']');
        b.append(",\"schema\":{");
        i = 0;
        for (Map.Entry<String, String> s : schema.entrySet()) {
            if (i++ > 0) b.append(',');
            b.append(esc(s.getKey())).append(':').append(s.getValue());
        }
        b.append("},\"classes\":{");
        i = 0;
        for (Map.Entry<String, Integer> c : classCounts.entrySet()) {
            if (i++ > 0) b.append(',');
            b.append(esc(c.getKey())).append(':').append(c.getValue());
        }
        b.append("}}");
        out.println(b);
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 1) {
            System.err.println("usage: java -jar replay-dump.jar match.dem   (or - to read the replay from stdin)");
            System.exit(2);
        }
        ReplayDump d = new ReplayDump();
        // "-": the replay comes in on stdin, so it never has to be written to disk.
        Source src = args[0].equals("-")
                ? new InputStreamSource(new java.io.BufferedInputStream(System.in, 1 << 20))
                : new MappedFileSource(args[0]);
        new SimpleRunner(src).runWith(d);
        d.write(new PrintStream(System.out, true, StandardCharsets.UTF_8));
    }
}
