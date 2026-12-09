import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>)['localStorage'] = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size;
      },
    } as Storage;

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  }, 15000);

  it('should render a nav with 19 feature links, 72 MCP badge, live alpha signal card, and 5-tab mobile bottom nav + /guide in drawer', () => {
    const fixture = TestBed.createComponent(App);
    const comp = fixture.componentInstance;
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelectorAll('.sidebar .nav a')).toHaveLength(19);
    expect(compiled.querySelector('.nav-tag.mcp')?.textContent?.trim()).toBe('72');
    expect(compiled.querySelectorAll('.mobile-bottom-nav .bottom-tab')).toHaveLength(5);
    expect(compiled.querySelector('.sidebar-alpha-card')?.textContent).toContain('ALPHA SIGNAL');

    comp.toggleMobileDrawer();
    fixture.detectChanges();
    expect(compiled.querySelector('.mobile-drawer-panel a[href="/guide"]')).toBeTruthy();
    comp.closeMobileDrawer();
  }, 15000);

  describe('theme toggle', () => {
    beforeEach(() => {
      const store = new Map<string, string>();
      (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => [...store.keys()][i] ?? null,
        get length() {
          return store.size;
        },
      } as Storage;
    });

    it('defaults to dark and applies data-theme="dark" to the root element', () => {
      const fixture = TestBed.createComponent(App);
      expect(fixture.componentInstance.theme()).toBe('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    });

    it('toggleTheme() flips through the 4 themes and persists the choice', () => {
      const fixture = TestBed.createComponent(App);
      const c = fixture.componentInstance;
      fixture.detectChanges();

      // dark -> apple-dark
      c.toggleTheme();
      expect(c.theme()).toBe('apple-dark');
      expect(localStorage.getItem('p2p.theme')).toBe('apple-dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('apple-dark');

      // apple-dark -> neon-pink
      c.toggleTheme();
      expect(c.theme()).toBe('neon-pink');
      expect(localStorage.getItem('p2p.theme')).toBe('neon-pink');
      expect(document.documentElement.getAttribute('data-theme')).toBe('neon-pink');

      // neon-pink -> light
      c.toggleTheme();
      expect(c.theme()).toBe('light');
      expect(localStorage.getItem('p2p.theme')).toBe('light');
      expect(document.documentElement.getAttribute('data-theme')).toBe('light');

      // light -> dark
      c.toggleTheme();
      expect(c.theme()).toBe('dark');
      expect(localStorage.getItem('p2p.theme')).toBe('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    });

    it('initialTheme() honors a stored apple-dark, neon-pink or light preference', () => {
      localStorage.setItem('p2p.theme', 'apple-dark');
      let fixture = TestBed.createComponent(App);
      expect(fixture.componentInstance.theme()).toBe('apple-dark');

      localStorage.setItem('p2p.theme', 'neon-pink');
      fixture = TestBed.createComponent(App);
      expect(fixture.componentInstance.theme()).toBe('neon-pink');

      localStorage.setItem('p2p.theme', 'light');
      fixture = TestBed.createComponent(App);
      expect(fixture.componentInstance.theme()).toBe('light');
    });

    it('renders the toggle button with the current theme label', () => {
      const fixture = TestBed.createComponent(App);
      fixture.detectChanges();
      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.textContent).toContain('Modo oscuro');
    });
  });

  describe('version resolution', () => {
    it('uses the p2p.version localStorage override when available', () => {
      const store = new Map<string, string>([['p2p.version', '1.2.3']]);
      (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => [...store.keys()][i] ?? null,
        get length() {
          return store.size;
        },
      } as Storage;
      const fixture = TestBed.createComponent(App);
      fixture.detectChanges();
      // read is sync for the localStorage path
      expect(fixture.componentInstance.version()).toBe('1.2.3');
      expect(fixture.nativeElement.textContent).toContain('v1.2.3');
    });

    it('falls back to 1.5.1 when no bridge or storage override exists', () => {
      delete (globalThis as Record<string, unknown>)['electron'];
      (globalThis as Record<string, unknown>)['localStorage'] = undefined;
      const fixture = TestBed.createComponent(App);
      fixture.detectChanges();
      expect(fixture.componentInstance.version()).toBe('1.5.1');
    });
  });

  describe('sidebar collapse', () => {
    it('toggles sidebarCollapsed and updates CSS classes and localStorage', () => {
      const store = new Map<string, string>();
      (globalThis as Record<string, unknown>)['localStorage'] = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => [...store.keys()][i] ?? null,
        get length() {
          return store.size;
        },
      } as Storage;

      const fixture = TestBed.createComponent(App);
      const comp = fixture.componentInstance;
      fixture.detectChanges();

      expect(comp.sidebarCollapsed()).toBe(false);
      const compiled = fixture.nativeElement as HTMLElement;
      expect(compiled.querySelector('.sidebar')?.classList.contains('collapsed')).toBe(false);

      comp.toggleSidebar();
      fixture.detectChanges();

      expect(comp.sidebarCollapsed()).toBe(true);
      expect(compiled.querySelector('.sidebar')?.classList.contains('collapsed')).toBe(true);
      expect(compiled.querySelector('.layout')?.classList.contains('sidebar-collapsed')).toBe(true);
      expect(store.get('p2p.sidebar_collapsed')).toBe('true');

      comp.toggleSidebar();
      fixture.detectChanges();

      expect(comp.sidebarCollapsed()).toBe(false);
      expect(compiled.querySelector('.sidebar')?.classList.contains('collapsed')).toBe(false);
      expect(store.get('p2p.sidebar_collapsed')).toBe('false');
    });

    it('renders the Quantum Glass Command Dock controls (edge toggle, operator card, search pill, recessed tabs, AI dock, alpha orb)', () => {
      const fixture = TestBed.createComponent(App);
      const comp = fixture.componentInstance;
      fixture.detectChanges();
      const compiled = fixture.nativeElement as HTMLElement;

      // 1. Edge collapse button
      const edgeToggle = compiled.querySelector('.sidebar-edge-toggle') as HTMLButtonElement | null;
      expect(edgeToggle).toBeTruthy();
      edgeToggle?.click();
      fixture.detectChanges();
      expect(comp.sidebarCollapsed()).toBe(true);
      edgeToggle?.click();
      fixture.detectChanges();
      expect(comp.sidebarCollapsed()).toBe(false);

      // 2. Operator desk card opens API modal
      const operatorCard = compiled.querySelector('.sidebar-operator-card') as HTMLButtonElement | null;
      expect(operatorCard).toBeTruthy();
      expect(comp.apiModalOpen()).toBe(false);
      operatorCard?.click();
      fixture.detectChanges();
      expect(comp.apiModalOpen()).toBe(true);
      comp.closeApiModal();

      // 3. Glass search pill triggers Command Palette
      const searchPill = compiled.querySelector('.sidebar-search-pill') as HTMLButtonElement | null;
      expect(searchPill).toBeTruthy();
      const paletteOpenBefore = comp.hotkeys.isPaletteOpen();
      searchPill?.click();
      fixture.detectChanges();
      expect(comp.hotkeys.isPaletteOpen()).toBe(!paletteOpenBefore);

      // 4. Recessed capsule tabs switch between quoting (4) and treasury (4) while preserving all 19 nav links
      expect(comp.sidebarToolsTab()).toBe('quoting');
      const treasuryTabBtn = compiled.querySelector('[data-sidebar-tab="treasury"]') as HTMLButtonElement | null;
      expect(treasuryTabBtn).toBeTruthy();
      treasuryTabBtn?.click();
      fixture.detectChanges();
      expect(comp.sidebarToolsTab()).toBe('treasury');
      expect(compiled.querySelectorAll('.sidebar .nav a')).toHaveLength(19);

      // 5. 4-tile AI & Governance dock + Alpha Orb
      expect(compiled.querySelectorAll('.nav-ai-dock-grid a')).toHaveLength(4);
      expect(compiled.querySelector('.sidebar-alpha-card .alpha-orb')).toBeTruthy();
    });
  });
});

