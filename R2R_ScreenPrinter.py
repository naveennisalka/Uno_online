"""Benchtop roll-to-roll screen printer (50 x 50 mm print area) - Fusion 360 build script.
Run: Fusion > Utilities > Add-Ins > Scripts and Add-Ins > "+" (create/link script) > point to this
folder, or paste into a new Python script, then Run with an empty design open.
All dimensions in mm. Web runs along X, squeegee strokes along Y, screen lifts along Z.
Motors: M1 unwind tension, M2 rewind, M3 nip web-advance, M4 screen lift (Z),
M5 squeegee stroke (Y) - all NEMA17; M6 squeegee press actuator (servo / micro linear).
"""
import adsk.core, adsk.fusion, math

S = 0.1  # mm -> cm (Fusion API internal units)


def run(_context: str):
    app = adsk.core.Application.get()
    design = adsk.fusion.Design.cast(app.activeProduct)
    root = design.rootComponent
    lib = app.materialLibraries.itemByName('Fusion Appearance Library')
    cache = {}

    def appear(name):
        if name in cache:
            return cache[name]
        a = design.appearances.itemByName(name)
        if a is None:
            a = design.appearances.addByCopy(lib.appearances.itemByName(name), name)
        cache[name] = a
        return a

    def newcomp(name):
        occ = root.occurrences.addNewComponent(adsk.core.Matrix3D.create())
        occ.component.name = name
        return occ.component

    def plane_for(comp, axis):
        return {'z': comp.xYConstructionPlane, 'y': comp.xZConstructionPlane,
                'x': comp.yZConstructionPlane}[axis]

    def to_model(axis, a, b, s):
        if axis == 'z':
            return (a, b, s)
        if axis == 'y':
            return (a, s, b)
        return (s, a, b)

    def sk_pt(sk, x, y, z):
        return sk.modelToSketchSpace(adsk.core.Point3D.create(x * S, y * S, z * S))

    def do_extrude(comp, prof, s0, s1, sgn, op):
        ext = comp.features.extrudeFeatures
        inp = ext.createInput(prof, op)
        inp.startExtent = adsk.fusion.OffsetStartDefinition.create(
            adsk.core.ValueInput.createByReal(sgn * s0 * S))
        d = adsk.fusion.ExtentDirections.PositiveExtentDirection if sgn > 0 else \
            adsk.fusion.ExtentDirections.NegativeExtentDirection
        inp.setOneSideExtent(adsk.fusion.DistanceExtentDefinition.create(
            adsk.core.ValueInput.createByReal((s1 - s0) * S)), d)
        return ext.add(inp)

    NEW = adsk.fusion.FeatureOperations.NewBodyFeatureOperation
    CUT = adsk.fusion.FeatureOperations.CutFeatureOperation

    # --- calibrate plane-normal direction for each axis ---
    SIGN = {}
    for axis in ['z', 'y', 'x']:
        for sgn in [1, -1]:
            sk = root.sketches.add(plane_for(root, axis))
            x, y, z = to_model(axis, 0, 0, 0)
            sk.sketchCurves.sketchCircles.addByCenterRadius(sk_pt(sk, x, y, z), 0.5)
            f = do_extrude(root, sk.profiles.item(0), 10, 20, sgn, NEW)
            bb = f.bodies.item(0).boundingBox
            lo = {'x': bb.minPoint.x, 'y': bb.minPoint.y, 'z': bb.minPoint.z}[axis] * 10
            hi = {'x': bb.maxPoint.x, 'y': bb.maxPoint.y, 'z': bb.maxPoint.z}[axis] * 10
            f.deleteMe()
            sk.deleteMe()
            if abs(lo - 10) < 0.01 and abs(hi - 20) < 0.01:
                SIGN[axis] = sgn
                break
        if axis not in SIGN:
            raise Exception('calibration failed for axis ' + axis)

    def finish(f, name, ap):
        b = f.bodies.item(0)
        b.name = name
        b.appearance = appear(ap)
        return b

    def box(comp, name, x0, x1, y0, y1, z0, z1, ap):
        sk = comp.sketches.add(comp.xYConstructionPlane)
        sk.sketchCurves.sketchLines.addTwoPointRectangle(sk_pt(sk, x0, y0, 0), sk_pt(sk, x1, y1, 0))
        return finish(do_extrude(comp, sk.profiles.item(0), z0, z1, SIGN['z'], NEW), name, ap)

    def frame(comp, name, o, i, z0, z1, ap):
        sk = comp.sketches.add(comp.xYConstructionPlane)
        L = sk.sketchCurves.sketchLines
        L.addTwoPointRectangle(sk_pt(sk, o[0], o[2], 0), sk_pt(sk, o[1], o[3], 0))
        L.addTwoPointRectangle(sk_pt(sk, i[0], i[2], 0), sk_pt(sk, i[1], i[3], 0))
        prof = None
        for k in range(sk.profiles.count):
            if sk.profiles.item(k).profileLoops.count == 2:
                prof = sk.profiles.item(k)
        return finish(do_extrude(comp, prof, z0, z1, SIGN['z'], NEW), name, ap)

    def cyl(comp, name, axis, a, b, r, s0, s1, ap):
        sk = comp.sketches.add(plane_for(comp, axis))
        x, y, z = to_model(axis, a, b, 0)
        sk.sketchCurves.sketchCircles.addByCenterRadius(sk_pt(sk, x, y, z), r * S)
        return finish(do_extrude(comp, sk.profiles.item(0), s0, s1, SIGN[axis], NEW), name, ap)

    BLACK = 'Plastic - Matte (Black)'
    ALU = 'Aluminum - Satin'
    STEEL = 'Steel - Satin'
    DARK = 'Paint - Metallic (Dark Grey)'

    def nema17(comp, name, axis, a, b, face, d, shaft_len):
        """NEMA17 stepper. axis 'y' -> (a,b)=(x,z); axis 'z' -> (a,b)=(x,y).
        face = mounting-face coordinate, d = +1/-1 direction the body extends."""
        H = 21.15

        def rng(t0, t1):
            p0, p1 = face + d * t0, face + d * t1
            return min(p0, p1), max(p0, p1)
        for i, (t0, t1, ap) in enumerate([(0, 8, BLACK), (8, 32, 'Aluminum - Bead Blasted'), (32, 40, BLACK)]):
            s0, s1 = rng(t0, t1)
            if axis == 'y':
                box(comp, '%s body %d' % (name, i + 1), a - H, a + H, s0, s1, b - H, b + H, ap)
            else:
                box(comp, '%s body %d' % (name, i + 1), a - H, a + H, b - H, b + H, s0, s1, ap)
        s0, s1 = rng(-2, 0)
        cyl(comp, name + ' boss', axis, a, b, 11, s0, s1, ALU)
        s0, s1 = rng(-2 - shaft_len, -2)
        cyl(comp, name + ' shaft', axis, a, b, 2.5, s0, s1, STEEL)
        # connector block on the back cap
        s0, s1 = rng(30, 40)
        if axis == 'y':
            box(comp, name + ' connector', a - 8, a + 8, s0, s1, b + H, b + H + 5, 'Plastic - Glossy (White)')
        else:
            box(comp, name + ' connector', a - 8, a + 8, b + H, b + H + 5, s0, s1, 'Plastic - Glossy (White)')

    def motor_mount_y(comp, name, a, b):
        # coupler + 4 standoffs between rear upright (y=54) and motor face (y=62)
        cyl(comp, name + ' coupler', 'y', a, b, 9, 54, 62, ALU)
        for i, (dx, dz) in enumerate([(-15.5, -15.5), (15.5, -15.5), (-15.5, 15.5), (15.5, 15.5)]):
            cyl(comp, '%s standoff %d' % (name, i + 1), 'y', a + dx, b + dz, 2.5, 54, 62, STEEL)

    def side_uprights(comp, name, x0, x1, z1):
        box(comp, name + ' upright front', x0, x1, -54, -46, 12, z1, ALU)
        box(comp, name + ' upright rear', x0, x1, 46, 54, 12, z1, ALU)

    # ================= BASE =================
    c = newcomp('Base')
    box(c, 'Base plate 440x250x12', -220, 220, -110, 140, 0, 12, 'Paint - Enamel Glossy (Dark Grey)')
    for i, (x, y) in enumerate([(-200, -90), (200, -90), (-200, 120), (200, 120)]):
        cyl(c, 'Foot %d' % (i + 1), 'z', x, y, 10, -8, 0, 'Rubber - Soft')

    # ================= UNWIND =================
    UX, UZ = -170, 90
    c = newcomp('Unwind Module')
    side_uprights(c, 'Unwind', UX - 25, UX + 25, 115)
    cyl(c, 'Unwind shaft 8mm', 'y', UX, UZ, 4, -60, 56, STEEL)
    cyl(c, 'Unwind flange bearing', 'y', UX, UZ, 11, -58, -54, STEEL)
    cyl(c, 'Unwind core 25mm', 'y', UX, UZ, 12.5, -40, 40, 'Plastic - Matte (Yellow)')
    cyl(c, 'Unwind film roll', 'y', UX, UZ, 35, -37.5, 37.5, 'Plastic - Translucent Matte (White)')
    motor_mount_y(c, 'Unwind', UX, UZ)
    nema17(c, 'M1 Unwind tension stepper', 'y', UX, UZ, 62, 1, 8)

    # ================= IDLER =================
    IX, IZ = -120, 70
    c = newcomp('Infeed Idler')
    side_uprights(c, 'Idler', IX - 15, IX + 15, 85)
    cyl(c, 'Idler shaft', 'y', IX, IZ, 4, -58, 58, STEEL)
    cyl(c, 'Idler roller 20mm', 'y', IX, IZ, 10, -38, 38, 'Aluminum - Polished')

    # ================= NIP DRIVE =================
    DX, DZ = 120, 70
    c = newcomp('Nip Drive (web advance)')
    side_uprights(c, 'Nip', DX - 15, DX + 15, 105)
    cyl(c, 'Drive shaft', 'y', DX, DZ, 4, -58, 56, STEEL)
    cyl(c, 'Drive roller (rubber) 20mm', 'y', DX, DZ, 10, -38, 38, 'Rubber - Soft')
    cyl(c, 'Pinch shaft', 'y', DX, 88, 3, -58, 58, STEEL)
    cyl(c, 'Pinch roller 16mm', 'y', DX, 88, 8, -38, 38, STEEL)
    for y in (-50, 50):
        cyl(c, 'Pinch pressure screw y%d' % y, 'z', DX, y, 3, 95, 115, STEEL)
        cyl(c, 'Pinch pressure knob y%d' % y, 'z', DX, y, 6, 115, 123, 'Plastic - Glossy (Black)')
    motor_mount_y(c, 'Nip', DX, DZ)
    nema17(c, 'M3 Web advance stepper', 'y', DX, DZ, 62, 1, 8)

    # ================= REWIND =================
    RX, RZ = 170, 50
    c = newcomp('Rewind Module')
    side_uprights(c, 'Rewind', RX - 25, RX + 25, 80)
    cyl(c, 'Rewind shaft 8mm', 'y', RX, RZ, 4, -60, 56, STEEL)
    cyl(c, 'Rewind flange bearing', 'y', RX, RZ, 11, -58, -54, STEEL)
    cyl(c, 'Rewind core 25mm', 'y', RX, RZ, 12.5, -40, 40, 'Plastic - Matte (Yellow)')
    cyl(c, 'Rewind printed roll', 'y', RX, RZ, 25, -37.5, 37.5, 'Plastic - Translucent Matte (White)')
    motor_mount_y(c, 'Rewind', RX, RZ)
    nema17(c, 'M2 Rewind stepper', 'y', RX, RZ, 62, 1, 8)

    # ================= PRINT BED =================
    c = newcomp('Vacuum Print Bed')
    box(c, 'Bed pedestal', -45, 45, -35, 35, 12, 68, ALU)
    platen = box(c, 'Vacuum platen 120x90', -60, 60, -45, 45, 68, 80, 'Aluminum - Bead Blasted')
    sk = c.sketches.add(c.xYConstructionPlane)
    for i in range(7):
        for j in range(7):
            sk.sketchCurves.sketchCircles.addByCenterRadius(
                sk_pt(sk, -27 + 9 * i, -27 + 9 * j, 0), 0.75 * S)
    profs = adsk.core.ObjectCollection.create()
    for k in range(sk.profiles.count):
        profs.add(sk.profiles.item(k))
    cut = do_extrude(c, profs, 76, 80, SIGN['z'], CUT)
    cut.name = 'Vacuum holes'
    cyl(c, 'Vacuum port', 'x', 0, 74, 3, 60, 72, 'Brass - Polished')
    box(c, 'Registration mark sensor bracket', -60, -52, -45, -37, 80, 81, BLACK)

    # ================= LIFT COLUMN (fixed) =================
    c = newcomp('Lift Column (Z axis, fixed)')
    box(c, 'Column plate', -100, 100, 122, 134, 12, 250, DARK)
    box(c, 'Top plate', -100, 100, 95, 134, 250, 260, DARK)
    for x in (-70, 70):
        box(c, 'Rod support x%d' % x, x - 12, x + 12, 102, 122, 12, 30, DARK)
        cyl(c, 'Z guide rod 10mm x%d' % x, 'z', x, 112, 5, 12, 250, STEEL)
    box(c, 'Z screw bearing block', -15, 15, 102, 122, 12, 25, DARK)
    cyl(c, 'Z lead screw T8', 'z', 0, 112, 4, 25, 248, STEEL)
    cyl(c, 'Z coupler', 'z', 0, 112, 9, 236, 250, ALU)
    nema17(c, 'M4 Screen lift stepper', 'z', 0, 112, 260, 1, 20)

    # ================= LIFT CARRIAGE (moves in Z) =================
    c = newcomp('Lift Carriage + Screen Arms (moves Z)')
    box(c, 'Carriage plate', -90, 90, 95, 103, 70, 170, DARK)
    for x in (-70, 70):
        box(c, 'LM10UU housing x%d' % x, x - 12, x + 12, 103, 121, 75, 165, ALU)
    box(c, 'Z lead nut block', -14, 14, 103, 121, 125, 145, 'Brass - Polished')
    box(c, 'Screen arm left', -80, -65, -95, 95, 85, 100, DARK)
    box(c, 'Screen arm right', 65, 80, -95, 95, 85, 100, DARK)
    for y in (-40, 40):
        cyl(c, 'Screen clamp knob L y%d' % y, 'x', y, 92.5, 6, -92, -80, 'Plastic - Glossy (Black)')
        cyl(c, 'Screen clamp knob R y%d' % y, 'x', y, 92.5, 6, 80, 92, 'Plastic - Glossy (Black)')
    # squeegee Y-axis rails
    box(c, 'Y end block front L', -82, -63, -95, -85, 100, 140, ALU)
    box(c, 'Y end block rear L', -82, -63, 85, 95, 100, 140, ALU)
    box(c, 'Y end block front R', 63, 105, -95, -85, 100, 140, ALU)
    box(c, 'Y end block rear R', 63, 105, 85, 95, 100, 140, ALU)
    for x in (-72.5, 72.5):
        cyl(c, 'Y guide rod 8mm x%d' % x, 'y', x, 125, 4, -95, 95, STEEL)
    cyl(c, 'Y lead screw T8', 'y', 97, 125, 4, -85, 95, STEEL)
    nema17(c, 'M5 Squeegee stroke stepper', 'y', 97, 125, -95, -1, 10)

    # ================= SCREEN =================
    c = newcomp('Screen 130x130 (50x50 image)')
    frame(c, 'Screen frame 130x130x15', (-65, 65, -65, 65), (-50, 50, -50, 50), 82, 97, 'Aluminum - Anodized Glossy (Grey)')
    box(c, 'Mesh 100x100', -50, 50, -50, 50, 82, 82.15, 'Plastic - Translucent Matte (Yellow)')
    frame(c, 'Emulsion stencil (50x50 open)', (-50, 50, -50, 50), (-25, 25, -25, 25), 82.15, 82.35,
          'Plastic - Translucent Glossy (Blue)')
    CY = 45  # squeegee park position (Y)
    cyl(c, 'Ink bead', 'x', CY - 12, 85.35, 3, -30, 30, 'Paint - Enamel Glossy (Red)')

    # ================= SQUEEGEE CARRIAGE =================
    c = newcomp('Squeegee Carriage (moves Y)')
    for x in (-72.5, 72.5):
        box(c, 'LM8UU block x%d' % x, x - 10.5, x + 10.5, CY - 12, CY + 12, 115, 135, ALU)
    box(c, 'Y lead nut block', 87, 107, CY - 10, CY + 10, 115, 135, 'Brass - Polished')
    box(c, 'Carriage bridge plate', -85, 107, CY - 12, CY + 12, 135, 143, DARK)
    box(c, 'M6 Squeegee press actuator (servo/linear)', -12, 12, CY - 10, CY + 10, 143, 183, 'Plastic - Matte (Blue)')
    cyl(c, 'Actuator push rod', 'z', 0, CY, 3, 115, 143, STEEL)
    for x in (-30, 30):
        cyl(c, 'Squeegee guide pin x%d' % x, 'z', x, CY, 3, 115, 152, STEEL)
        cyl(c, 'Guide bushing x%d' % x, 'z', x, CY, 6, 143, 150, 'Brass - Polished')
    box(c, 'Squeegee holder', -42, 42, CY - 6, CY + 6, 100, 115, ALU)
    box(c, 'Squeegee blade 75mm PU', -37.5, 37.5, CY - 2.5, CY + 2.5, 82.35, 100, 'Plastic - Matte (Green)')

    # ================= ELECTRONICS =================
    c = newcomp('Electronics')
    box(c, 'Controller box (MCU + stepper drivers)', -150, -40, -105, -65, 12, 52, BLACK)
    box(c, 'LCD 2004', -135, -85, -97, -73, 52, 53, 'Glass (Blue)')
    cyl(c, 'Encoder knob', 'z', -72, -85, 6, 52, 60, 'Aluminum - Polished')
    cyl(c, 'E-stop base', 'z', -52, -85, 10, 52, 56, 'Plastic - Glossy (Yellow)')
    cyl(c, 'E-stop button', 'z', -52, -85, 8, 56, 66, 'Plastic - Glossy (Red)')
    box(c, 'PSU 24V', -210, -120, 70, 135, 12, 50, 'Paint - Metallic (Silver)')

    # ================= WEB =================
    c = newcomp('Web (PET film 70mm)')
    sk = c.sketches.add(c.xZConstructionPlane)

    def P(p):
        return sk_pt(sk, p[0], 0, p[1])

    def top_tangent(c1, r1, c2, r2):
        dx, dz = c2[0] - c1[0], c2[1] - c1[1]
        L = math.hypot(dx, dz)
        ux, uz = dx / L, dz / L
        k = (r1 - r2) / L
        h = math.sqrt(1 - k * k)
        px, pz = -uz, ux
        if pz < 0:
            px, pz = -px, -pz
        nx, nz = k * ux + h * px, k * uz + h * pz
        return (c1[0] + r1 * nx, c1[1] + r1 * nz), (c2[0] + r2 * nx, c2[1] + r2 * nz)

    def arcmid(cc, r, pa, pb):
        a1 = math.atan2(pa[1] - cc[1], pa[0] - cc[0])
        a2 = math.atan2(pb[1] - cc[1], pb[0] - cc[0])
        am = (a1 + a2) / 2
        return (cc[0] + r * math.cos(am), cc[1] + r * math.sin(am))

    lines = sk.sketchCurves.sketchLines
    arcs = sk.sketchCurves.sketchArcs

    def path(o):
        """web centre-line offset o above the roller surfaces; returns (start, end) sketch points"""
        U, RU = (UX, UZ), 35 + o
        I, RI = (IX, IZ), 10 + o
        D, RD = (DX, DZ), 10 + o
        W, RW = (RX, RZ), 25 + o
        p1, p2 = top_tangent(U, RU, I, RI)
        q1, q2 = top_tangent(D, RD, W, RW)
        topI = (IX, IZ + RI)
        topD = (DX, DZ + RD)
        l1 = lines.addByTwoPoints(P(p1), P(p2))
        l2 = lines.addByTwoPoints(P(topI), P(topD))
        l3 = lines.addByTwoPoints(P(q1), P(q2))
        arcs.addByThreePoints(l1.endSketchPoint, P(arcmid(I, RI, p2, topI)), l2.startSketchPoint)
        arcs.addByThreePoints(l2.endSketchPoint, P(arcmid(D, RD, topD, q1)), l3.startSketchPoint)
        return l1.startSketchPoint, l3.endSketchPoint

    s_in, e_in = path(0.0)
    s_out, e_out = path(0.3)
    lines.addByTwoPoints(s_in, s_out)
    lines.addByTwoPoints(e_in, e_out)
    prof = sk.profiles.item(0)
    best = 0
    for k in range(sk.profiles.count):
        a = sk.profiles.item(k).areaProperties().area
        if a > best:
            best, prof = a, sk.profiles.item(k)
    ext = c.features.extrudeFeatures
    inp = ext.createInput(prof, NEW)
    inp.setSymmetricExtent(adsk.core.ValueInput.createByReal(70 * S), True)
    f = ext.add(inp)
    finish(f, 'PET web 70mm x 0.3mm', 'Plastic - Translucent Glossy (White)')

    # summary
    nb = 0
    for k in range(root.occurrences.count):
        oc = root.occurrences.item(k)
        nb += oc.component.bRepBodies.count
        print(oc.component.name, oc.component.bRepBodies.count)
    print('total bodies', nb, 'SIGN', SIGN)
    app.activeViewport.fit()
