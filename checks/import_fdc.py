"""Build an attributed subset from the USDA SR Legacy April 2018 CSV zip.
Usage: python checks/import_fdc.py /path/to/FoodData_Central_sr_legacy_food_csv_2018-04.zip
Only explicitly reviewed mappings; uncertain equivalents (paneer, jaggery, generic oil)
remain unavailable. The underlying USDA data are CC0.
"""
import csv, io, json, sys, zipfile
from pathlib import Path
MAPPING={
'rice':168877,'cooked rice':168878,'whole wheat flour':168893,'refined wheat flour':168894,
'semolina':168933,'chickpeas':173756,'cooked chickpeas':173757,'red lentils':172420,
'whole mung beans':174256,'kidney beans':175193,'spinach':168462,'tomato':170457,'onion':170000,'potato':170026,
'curd':171284,'milk':171265,'egg':171287,'salt':173468,'sugar':169655,'water':173647,'carrot':170393,
'cucumber':168409,'green peas':170419,'peanuts':172430,'avocado':171705,'mango':169910,'mushrooms':169251,
'garlic':169230,'ginger':169231,'lemon juice':167747,'eggplant':169228,'pumpkin':168448,'cooked black beans':173735,
'cashews':170162,'coconut':170169,'coconut milk':170172,'olive oil':171413,'mustard oil':172337,'coconut oil':171412,
'ghee':173412,'cumin':170923,'turmeric':172231,'black pepper':170931,'mustard seeds':170929,'coriander seeds':170922,
'sesame seeds':170150,'rice flour':169714,'gram flour':174288,'tapioca pearls':169717,'soy sauce':174277,
'penne':168927,'feta':173420,'butter':173430,'firm tofu':172475,'corn tortillas':173241,'flour tortillas':173242,
'lime juice':168156,'paprika':171329,'oregano':171328,'cardamom':170919,'green chilli':170497,
'zucchini':169291,'bell pepper':170108,'green beans':169961,'fennel powder':171323,'dry ginger powder':170926,
'tamarind pulp':167763,
}
NUTRIENTS={1008:'kcal',1062:'kJ',1003:'protein',1005:'carbs',1004:'fat',1258:'saturatedFat',1079:'fibre',
2000:'sugar',1093:'sodium',1087:'calcium',1089:'iron',1092:'potassium',1090:'magnesium',1106:'vitaminA',1162:'vitaminC'}
with zipfile.ZipFile(sys.argv[1]) as z:
    def table(name):
        member=next(p for p in z.namelist() if p.endswith('/'+name+'.csv'))
        return csv.DictReader(io.TextIOWrapper(z.open(member),encoding='utf-8-sig'))
    wanted=set(MAPPING.values())
    byid={int(r['fdc_id']):{'fdcId':int(r['fdc_id']),'description':r['description'],'source':'USDA FoodData Central SR Legacy','version':'2018-04','basis':'per 100g edible portion','nutrients':{},'portions':{}} for r in table('food') if int(r['fdc_id']) in wanted}
    for r in table('food_nutrient'):
        fid,nid=int(r['fdc_id']),int(r['nutrient_id'])
        if fid in wanted and nid in NUTRIENTS and r['amount']:
            byid[fid]['nutrients'][NUTRIENTS[nid]]=float(r['amount'])
    for r in table('food_portion'):
        fid=int(r['fdc_id']); modifier=r['modifier']
        if fid not in wanted or not r['gram_weight'] or r['amount']!='1': continue
        # Only unambiguous volume/size descriptions, no arbitrary piece assumption.
        unit={'cup':'cup','tsp':'tsp','tbsp':'tbsp','tablespoon':'tbsp','liter':'L','large':'large'}.get(modifier)
        if unit: byid[fid]['portions'][unit]=float(r['gram_weight'])
    out={name:byid[fid] for name,fid in MAPPING.items()}
    dest=Path(__file__).resolve().parents[1]/'web/src/kitchen/nutrition-data.json'
    dest.write_text(json.dumps(out,indent=2,ensure_ascii=False)+'\n')
    print(f'Imported {len(out)} explicitly mapped USDA records.')
