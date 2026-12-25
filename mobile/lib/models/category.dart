/// Same category strings as the server: one theme plus any mix of groups,
/// e.g. `all`, `tr_celeb,world_football`, `origin:football`.
const _origin = 'origin:';

const birthGroups = {
  'world_football': '⚽ Dünya futbolu',
  'world_celeb': '🎬 Dünya yıldızları',
  'superlig': '🏟️ Süper Lig',
  'turk_football': '🇹🇷 Türk futbolcular',
  'tr_celeb': '⭐ Türk ünlüler',
};
const originGroups = {
  'football': '⚽ Futbolcular',
  'hollywood': '🎬 Film / Dizi',
};

bool isOriginCategory(String c) => c.startsWith(_origin);

List<String> categoryGroups(String c) =>
    (isOriginCategory(c) ? c.substring(_origin.length) : c)
        .split(',')
        // The server's name for these two together.
        .expand((g) => g == 'tr_football' ? ['superlig', 'turk_football'] : [g])
        .toList();

/// Adds or removes one group; none or all of them both mean "mixed".
String toggleCategoryGroup(String c, String group) {
  final roots = isOriginCategory(c);
  final known = roots ? originGroups : birthGroups;
  final next = categoryGroups(c).where(known.containsKey).toSet();
  if (!next.remove(group)) next.add(group);
  final prefix = roots ? _origin : '';
  if (next.isEmpty || next.length == known.length) return '${prefix}all';
  return '$prefix${(next.toList()..sort()).join(',')}';
}

String categoryTitle(String c) {
  if (c == 'tr_il') return 'Türkiye İl Avı';
  final known = isOriginCategory(c) ? originGroups : birthGroups;
  final names = categoryGroups(c).map((g) => known[g] ?? 'Karışık').join(' + ');
  return isOriginCategory(c) ? 'Kökeni · $names' : names;
}
