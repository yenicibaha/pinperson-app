import 'package:latlong2/latlong.dart';

import 'country_names.dart';

class Birthplace {
  final String city;
  final String country;
  final String countryCode;
  final double lat;
  final double lng;

  const Birthplace({
    required this.city,
    required this.country,
    required this.countryCode,
    required this.lat,
    required this.lng,
  });

  factory Birthplace.fromJson(Map<String, dynamic> json) => Birthplace(
        city: (json['city'] ?? '') as String,
        country: (json['country'] ?? '') as String,
        countryCode: (json['countryCode'] ?? '') as String,
        lat: (json['lat'] as num).toDouble(),
        lng: (json['lng'] as num).toDouble(),
      );

  String get displayLabel => country.isNotEmpty ? '$city, $country' : city;
}

class ImageAttribution {
  final String author;
  final String license;
  final String sourceUrl;

  const ImageAttribution({
    required this.author,
    required this.license,
    required this.sourceUrl,
  });

  factory ImageAttribution.fromJson(Map<String, dynamic> json) =>
      ImageAttribution(
        author: (json['author'] ?? 'Wikimedia Commons') as String,
        license: (json['license'] ?? '') as String,
        sourceUrl: (json['sourceUrl'] ?? '') as String,
      );
}

class PublicRoundPrompt {
  final String id;
  final String category; // 'football' | 'hollywood'
  final String? name; // null when faceOnly=true
  final int? birthYear; // null when faceOnly=true
  final int difficultyTier;
  final String? portraitUrl;
  final bool faceOnly;
  final bool turkeyView; // open the map on Turkey
  final bool asksOrigin; // family roots instead of birthplace

  const PublicRoundPrompt({
    required this.id,
    required this.category,
    this.name,
    this.birthYear,
    required this.difficultyTier,
    this.portraitUrl,
    required this.faceOnly,
    this.turkeyView = false,
    this.asksOrigin = false,
  });

  factory PublicRoundPrompt.fromJson(Map<String, dynamic> json) =>
      PublicRoundPrompt(
        id: (json['id'] ?? '') as String,
        category: (json['category'] ?? 'football') as String,
        name: json['name'] as String?,
        birthYear: (json['birthYear'] as num?)?.toInt(),
        difficultyTier: (json['difficultyTier'] as num?)?.toInt() ?? 1,
        portraitUrl: json['portraitUrl'] as String?,
        faceOnly: json['faceOnly'] == true,
        turkeyView: json['view'] == 'turkey',
        asksOrigin: json['ask'] == 'origin',
      );

  String get categoryLabelTr =>
      category == 'football' ? 'Futbolcu' : 'Hollywood';
  String get categoryEmoji => category == 'football' ? '⚽' : '🎬';
}

/// One country the family comes from (roots theme only).
class OriginPoint {
  final String countryCode;
  final double lat;
  final double lng;

  const OriginPoint(this.countryCode, this.lat, this.lng);
}

class RevealedAnswer {
  final String id;
  final String name;
  final String category;
  final Birthplace birthplace;
  final int birthYear;
  final bool surprise;
  final String funFactTr;
  final String funFactEn;
  final ImageAttribution attribution;
  final List<OriginPoint> origins;

  const RevealedAnswer({
    required this.id,
    required this.name,
    required this.category,
    required this.birthplace,
    required this.birthYear,
    required this.surprise,
    required this.funFactTr,
    required this.funFactEn,
    required this.attribution,
    this.origins = const [],
  });

  bool get isOrigin => origins.isNotEmpty;

  /// Where the answer pin goes: with several countries, the one nearest the guess.
  LatLng pin([LatLng? guess]) {
    if (origins.isEmpty) return LatLng(birthplace.lat, birthplace.lng);
    final pts = [for (final o in origins) LatLng(o.lat, o.lng)];
    if (guess == null) return pts.first;
    const d = Distance();
    return pts.reduce((a, b) => d(guess, b) < d(guess, a) ? b : a);
  }

  String get placeLabel => origins.isEmpty
      ? birthplace.displayLabel
      : origins
          .map((o) => countryNamesTr[o.countryCode] ?? o.countryCode)
          .join(', ');

  factory RevealedAnswer.fromJson(Map<String, dynamic> json) {
    final ff = json['funFact'] as Map<String, dynamic>? ?? const {};
    return RevealedAnswer(
      id: (json['id'] ?? '') as String,
      name: (json['name'] ?? '') as String,
      category: (json['category'] ?? 'football') as String,
      birthplace: Birthplace.fromJson(
          (json['birthplace'] as Map<String, dynamic>?) ?? const {}),
      birthYear: (json['birthYear'] as num?)?.toInt() ?? 0,
      surprise: json['surprise'] == true,
      funFactTr: (ff['tr'] ?? '') as String,
      funFactEn: (ff['en'] ?? '') as String,
      attribution: ImageAttribution.fromJson(
          (json['attribution'] as Map<String, dynamic>?) ?? const {}),
      origins: [
        for (final o in (json['origins'] as List?) ?? const [])
          OriginPoint(o['countryCode'] as String, (o['lat'] as num).toDouble(),
              (o['lng'] as num).toDouble()),
      ],
    );
  }
}

class GuessResult {
  final int roundIndex;
  final double guessLat;
  final double guessLng;
  final double distanceKm;
  final int baseScore;
  final double bonusMultiplier;
  final int score;
  final bool bullseye;
  final RevealedAnswer answer;

  const GuessResult({
    required this.roundIndex,
    required this.guessLat,
    required this.guessLng,
    required this.distanceKm,
    required this.baseScore,
    required this.bonusMultiplier,
    required this.score,
    required this.bullseye,
    required this.answer,
  });

  factory GuessResult.fromJson(Map<String, dynamic> json) => GuessResult(
        roundIndex: (json['roundIndex'] as num).toInt(),
        guessLat: (json['guessLat'] as num).toDouble(),
        guessLng: (json['guessLng'] as num).toDouble(),
        distanceKm: (json['distanceKm'] as num).toDouble(),
        baseScore: (json['baseScore'] as num).toInt(),
        bonusMultiplier: (json['bonusMultiplier'] as num?)?.toDouble() ?? 1.0,
        score: (json['score'] as num).toInt(),
        bullseye: json['bullseye'] == true,
        answer: RevealedAnswer.fromJson(json['answer'] as Map<String, dynamic>),
      );

  String get distanceEmoji {
    if (distanceKm <= 50) return '🎯';
    if (distanceKm <= 350) return '🟩';
    if (distanceKm <= 1200) return '🟨';
    if (distanceKm <= 3000) return '🟧';
    return '🟥';
  }
}

class CreditEntry {
  final String id;
  final String name;
  final String category;
  final String author;
  final String license;
  final String sourceUrl;

  const CreditEntry({
    required this.id,
    required this.name,
    required this.category,
    required this.author,
    required this.license,
    required this.sourceUrl,
  });

  factory CreditEntry.fromJson(Map<String, dynamic> json) => CreditEntry(
        id: (json['id'] ?? '') as String,
        name: (json['name'] ?? '') as String,
        category: (json['category'] ?? '') as String,
        author: (json['author'] ?? 'Wikimedia Commons') as String,
        license: (json['license'] ?? '') as String,
        sourceUrl: (json['sourceUrl'] ?? '') as String,
      );
}
