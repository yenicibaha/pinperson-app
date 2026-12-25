import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/category.dart';
import '../theme/app_theme.dart';

/// Theme first (birthplace or family roots), then groups that can be combined.
class CategoryPicker extends StatelessWidget {
  final String value;
  final ValueChanged<String> onChanged;

  const CategoryPicker({super.key, required this.value, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final roots = isOriginCategory(value);
    final groups = roots ? originGroups : birthGroups;
    final on = categoryGroups(value);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(spacing: 8, runSpacing: 8, children: [
          _chip('Doğduğu yer', !roots, () => onChanged('all')),
          _chip('Kökeni', roots, () => onChanged('origin:all')),
        ]),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Text(
            roots
                ? 'Ailesi hangi ülkeden? Doğduğu ülke sayılmaz.'
                : 'Kategorileri seçip karıştırabilirsin.',
            style: const TextStyle(
                fontSize: 12.5, color: AppColors.textSecondary),
          ),
        ),
        Wrap(spacing: 8, runSpacing: 8, children: [
          _chip('🌍 Karışık', on.contains('all'),
              () => onChanged(roots ? 'origin:all' : 'all')),
          for (final g in groups.entries)
            _chip(g.value, on.contains(g.key),
                () => onChanged(toggleCategoryGroup(value, g.key))),
          if (!roots)
            _chip('📍 Türkiye İl Avı', value == 'tr_il',
                () => onChanged('tr_il')),
        ]),
      ],
    );
  }

  Widget _chip(String label, bool selected, VoidCallback onTap) => ChoiceChip(
        label: Text(label),
        selected: selected,
        onSelected: (_) {
          HapticFeedback.selectionClick();
          onTap();
        },
        selectedColor: AppColors.primary.withValues(alpha: 0.22),
        side: BorderSide(
            color: selected ? AppColors.primary : AppColors.border, width: 1.4),
        labelStyle: TextStyle(
          color: selected ? AppColors.primary : AppColors.textPrimary,
          fontWeight: FontWeight.w800,
          fontSize: 12.5,
        ),
      );
}
