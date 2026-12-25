import 'package:flutter/material.dart';
import 'screens/home_screen.dart';
import 'services/api_service.dart';
import 'services/duel_socket_service.dart';
import 'services/local_prefs_service.dart';
import 'theme/app_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = LocalPrefsService();
  await prefs.init();

  final api = ApiService(() => prefs.serverUrl);
  final duel = DuelSocketService(
    serverUrlGetter: () => prefs.serverUrl,
    playerIdGetter: () => prefs.playerId,
    nicknameGetter: () => prefs.nickname,
    ensureIdentity: () => api.ensureIdentity(prefs),
    playerTokenGetter: () => prefs.playerToken,
    onIdentityRejected: prefs.clearToken,
  );

  runApp(FaceGuessrApp(prefs: prefs, api: api, duel: duel));
}

class FaceGuessrApp extends StatelessWidget {
  final LocalPrefsService prefs;
  final ApiService api;
  final DuelSocketService duel;

  const FaceGuessrApp({
    super.key,
    required this.prefs,
    required this.api,
    required this.duel,
  });

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Pin Person',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.darkTheme(),
      home: HomeScreen(prefs: prefs, api: api, duel: duel),
    );
  }
}
