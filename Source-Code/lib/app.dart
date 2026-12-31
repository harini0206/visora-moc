import 'package:material_ui/material_ui.dart';

import 'providers/visitor_provider.dart';
import 'screens/admin_screen.dart';
import 'screens/dashboard_screen.dart';
import 'screens/guide_screen.dart';
import 'screens/history_screen.dart';
import 'screens/register_visitor_screen.dart';
import 'screens/security_guard_screen.dart';
import 'theme/app_theme.dart';
import 'widgets/offline_status_banner.dart';

typedef RainWaterApp = VisoraApp;

class VisoraApp extends StatefulWidget {
  const VisoraApp({super.key, this.provider});

  final VisitorProvider? provider;

  @override
  State<VisoraApp> createState() => _VisoraAppState();
}

class _VisoraAppState extends State<VisoraApp> {
  late final VisitorProvider _provider;
  late final bool _ownsProvider;
  ThemeMode _themeMode = ThemeMode.light;
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    _ownsProvider = widget.provider == null;
    _provider = widget.provider ?? VisitorProvider();
    if (_ownsProvider) {
      _provider.init();
    }
  }

  @override
  void dispose() {
    if (_ownsProvider) {
      _provider.dispose();
    }
    super.dispose();
  }

  void _toggleTheme() {
    setState(() {
      _themeMode = _themeMode == ThemeMode.light ? ThemeMode.dark : ThemeMode.light;
    });
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Visora — Neighbourhood Visitor Management',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: _themeMode,
      home: AnimatedBuilder(
        animation: _provider,
        builder: (context, _) {
          final destinations = <Widget>[
            DashboardScreen(
              provider: _provider,
              onRegisterVisitor: () => setState(() => _selectedIndex = 1),
              onOpenLog: () => setState(() => _selectedIndex = 2),
            ),
            RegisterVisitorScreen(
              provider: _provider,
              onRegistered: () => setState(() => _selectedIndex = 2),
            ),
            HistoryScreen(provider: _provider),
            GuideScreen(provider: _provider),
            if (_provider.activeRole.canCheckInOut) SecurityGuardScreen(provider: _provider),
            if (_provider.activeRole.canAccessAdminPanel) AdminScreen(provider: _provider),
          ];

          final safeIndex = _selectedIndex >= destinations.length ? 0 : _selectedIndex;

          return LayoutBuilder(
            builder: (context, constraints) {
              final isWide = constraints.maxWidth >= 720;
              final bodyContent = Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1080),
                  child: Column(
                    children: [
                      OfflineStatusBanner(provider: _provider),
                      Expanded(
                        child: IndexedStack(
                          index: safeIndex,
                          children: destinations,
                        ),
                      ),
                    ],
                  ),
                ),
              );

              if (isWide) {
                return Scaffold(
                  body: Row(
                    children: [
                      NavigationRail(
                        selectedIndex: safeIndex,
                        onDestinationSelected: (i) => setState(() => _selectedIndex = i),
                        labelType: NavigationRailLabelType.all,
                        leading: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 16),
                          child: Container(
                            width: 44,
                            height: 44,
                            decoration: BoxDecoration(
                              gradient: AppTheme.brandGradient,
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: const Icon(Icons.shield_outlined, color: Colors.white),
                          ),
                        ),
                        trailing: Expanded(
                          child: Align(
                            alignment: Alignment.bottomCenter,
                            child: Padding(
                              padding: const EdgeInsets.only(bottom: 16),
                              child: IconButton(
                                tooltip: 'Toggle theme',
                                onPressed: _toggleTheme,
                                icon: Icon(
                                  _themeMode == ThemeMode.light
                                      ? Icons.dark_mode_outlined
                                      : Icons.light_mode_outlined,
                                ),
                              ),
                            ),
                          ),
                        ),
                        destinations: [
                          const NavigationRailDestination(
                            icon: Icon(Icons.home_outlined),
                            selectedIcon: Icon(Icons.home),
                            label: Text('Home'),
                          ),
                          const NavigationRailDestination(
                            icon: Icon(Icons.person_add_alt_1_outlined),
                            selectedIcon: Icon(Icons.person_add_alt_1),
                            label: Text('Register'),
                          ),
                          const NavigationRailDestination(
                            icon: Icon(Icons.list_alt_outlined),
                            selectedIcon: Icon(Icons.list_alt),
                            label: Text('Log'),
                          ),
                          const NavigationRailDestination(
                            icon: Icon(Icons.apartment_outlined),
                            selectedIcon: Icon(Icons.apartment),
                            label: Text('Directory'),
                          ),
                          if (_provider.activeRole.canCheckInOut)
                            const NavigationRailDestination(
                              icon: Icon(Icons.security_outlined),
                              selectedIcon: Icon(Icons.security),
                              label: Text('Security'),
                            ),
                          if (_provider.activeRole.canAccessAdminPanel)
                            const NavigationRailDestination(
                              icon: Icon(Icons.admin_panel_settings_outlined),
                              selectedIcon: Icon(Icons.admin_panel_settings),
                              label: Text('Admin'),
                            ),
                        ],
                      ),
                      const VerticalDivider(width: 1),
                      Expanded(child: SafeArea(child: bodyContent)),
                    ],
                  ),
                );
              }

              return Scaffold(
                appBar: AppBar(
                  toolbarHeight: 48,
                  actions: [
                    IconButton(
                      tooltip: 'Toggle theme',
                      onPressed: _toggleTheme,
                      icon: Icon(
                        _themeMode == ThemeMode.light
                            ? Icons.dark_mode_outlined
                            : Icons.light_mode_outlined,
                      ),
                    ),
                  ],
                ),
                body: SafeArea(child: bodyContent),
                bottomNavigationBar: NavigationBar(
                  selectedIndex: safeIndex,
                  onDestinationSelected: (index) => setState(() => _selectedIndex = index),
                  destinations: [
                    const NavigationDestination(
                      icon: Icon(Icons.home_outlined),
                      selectedIcon: Icon(Icons.home),
                      label: 'Home',
                    ),
                    const NavigationDestination(
                      icon: Icon(Icons.person_add_alt_1_outlined),
                      selectedIcon: Icon(Icons.person_add_alt_1),
                      label: 'Register',
                    ),
                    const NavigationDestination(
                      icon: Icon(Icons.list_alt_outlined),
                      selectedIcon: Icon(Icons.list_alt),
                      label: 'Log',
                    ),
                    const NavigationDestination(
                      icon: Icon(Icons.apartment_outlined),
                      selectedIcon: Icon(Icons.apartment),
                      label: 'Directory',
                    ),
                    if (_provider.activeRole.canCheckInOut)
                      const NavigationDestination(
                        icon: Icon(Icons.security_outlined),
                        selectedIcon: Icon(Icons.security),
                        label: 'Security',
                      ),
                    if (_provider.activeRole.canAccessAdminPanel)
                      const NavigationDestination(
                        icon: Icon(Icons.admin_panel_settings_outlined),
                        selectedIcon: Icon(Icons.admin_panel_settings),
                        label: 'Admin',
                      ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}
