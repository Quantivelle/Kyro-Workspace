// Development data only. Physical chapter starts and selected claims were
// located in these editions before evaluating the model. No PDF text, model
// answers or chapter lookup tables are bundled with the browser application.
// [PDF page, start, end, SHA-256 prefix of the unmodified span, criterion, kind]
// Offsets are UTF-16. Use the digest to fail closed if extraction changes.
export const editions = new Map([
    ['b7b2dce33b293003415dc37d65689abd9784e9f0b661b9eb2e71b16551b6a24f', {
        name: 'Class IX Economics', pages: 68, starts: [15, 30, 43, 56], points: [
            [15, 1106, 1180, '0f4f1f7ac4d6d471', 'village-households'],
            [16, 1248, 1307, 'a523aa8194db9a8c', 'working-capital'],
            [17, 630, 705, '834a7ed0740bb9d1', 'hectare'],
            [19, 828, 933, '60346435401a2277', 'water-table'],
            [19, 2606, 2726, 'c9c2226ee156a72b', 'crop-table', 'table'],
            [30, 143, 258, 'e690d9b0d9572ab9', 'human-capital'],
            [36, 317, 383, 'ec680df2127f1647', 'literacy-by-year'],
            [37, 1409, 1483, '17925c2d02727c27', 'infant-mortality'],
            [39, 828, 927, '2a603103f7dc4a5b', 'seasonal-unemployment'],
            [46, 1186, 1339, '44cf971ebcbbb59a', 'calories-rural-urban'],
            [46, 1678, 1844, '731fed75b4f29183', 'poverty-lines-2000'],
            [50, 1869, 2035, 'c12eee423df565fc', 'country-table', 'table'],
            [52, 1484, 1574, '3d73bab5f6f8c5de', 'unequal-resources'],
            [53, 1167, 1306, 'b79faf2c028373eb', 'allowance-condition'],
            [56, 24, 125, '503f8b64a20936b5', 'food-security'],
            [60, 147, 215, 'db369ea3acadadb9', 'seasonal-hunger'],
            [61, 1896, 1999, '0e0fcfbb9c45d75e', 'support-price'],
            [66, 616, 717, 'f0305cfcc7e07c46', 'ration-shop-share']
        ]
    }],
    ['6ebd0a14425fd6b5b38798a8c761c24300d01c08db6d07770cf98b41acafc259', {
        name: 'Class IX Science', pages: 232, starts: [15, 28, 45, 60, 71, 82, 94, 112, 128, 145, 160, 174, 190, 203, 217], points: [
            [46, 348, 453, '0100c08dc626ea17', 'conservation'],
            [115, 1015, 1123, 'eeed92e47b0b02ab', 'average-speed-rule'],
            [115, 1133, 1191, '3457b45ccf88d79d', 'speed-fraction', 'visual'],
            [168, 2786, 2877, '2dbde367372edfe0', 'mechanical-energy'],
            [187, 336, 368, '62defe1c3ae7c38e', 'vacuum']
        ]
    }],
    ['90f60fd120fc5585f654eb1c26f5898f0e884d6f50ea11b6fcb7016ab2e4bea2', {
        name: 'Class IX Mathematics', pages: 356, starts: [8, 35, 58, 73, 85, 96, 116, 142, 159, 175, 195, 204, 215, 245, 278], points: [
            [38, 2307, 2356, '4bddcd5ff7c6f46f', 'degree-exception'],
            [76, 1034, 1108, '8c50878db36dd566', 'solutions'],
            [112, 362, 406, 'd284089c478987e1', 'angle-sum'],
            [288, 238, 282, '238fbf78a12a475d', 'probability-fraction', 'visual']
        ]
    }]
]);
