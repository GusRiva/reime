#!/usr/bin/env bash
set -ex

# Where to place files in your current repo

DEST_ROOT="$PWD"

fetch_files () {
local REPO_URL="$1"
shift
local FILES=("$@")


local TMP_DIR
TMP_DIR=$(mktemp -d)

echo "Fetching from $REPO_URL"

git clone --depth 1 --filter=blob:none --no-checkout "$REPO_URL" "$TMP_DIR"

pushd "$TMP_DIR" > /dev/null

git sparse-checkout init --cone
git sparse-checkout set "${FILES[@]}"
git checkout

for f in "${FILES[@]}"; do
    mkdir -p "$DEST_ROOT/$(dirname "$f")"
    cp "$f" "$DEST_ROOT/$f"
done

popd > /dev/null
rm -rf "$TMP_DIR"

}

# ---- DEFINE YOUR SOURCES HERE ----

fetch_files "https://gitlab.ub.uni-heidelberg.de/editions/EditionArmerHeinrich.git" \
"texts/AH_A.xml" \
"texts/AH_Ba.xml" \
"texts/AH_Bb.xml" \
"texts/AH_C.xml" \
"texts/AH_D.xml" \
"texts/AH_E.xml" \
"texts/AH_F.xml"

fetch_files "https://gitlab.ub.uni-heidelberg.de/editions/EditionErek.git" \
"texts/Erek_A_Wien.xml" \
"texts/Erek_K_Koblenz.xml" \
"texts/Erek_V_StPoelten.xml" \
"texts/Erek_W_Wolfenbuettel.xml"

fetch_files "https://gitlab.ub.uni-heidelberg.de/editions/EditionIwein.git" \
"texts/Iwein_a_Dresden.xml" \
"texts/Iwein_A_Heidelberg.xml" \
"texts/Iwein_B_Giessen.xml" \
"texts/Iwein_b_Heidelberg.xml" \
"texts/Iwein_B_translation.xml" \
"texts/Iwein_c_Heidelberg.xml" \
"texts/Iwein_C_Muenchen.xml" \
"texts/Iwein_D_Florenz.xml" \
"texts/Iwein_d_Wien.xml" \
"texts/Iwein_E_Berlin.xml" \
"texts/Iwein_f_Dresden.xml" \
"texts/Iwein_F_Linz.xml" \
"texts/Iwein_G_Nuernberg.xml" \
"texts/Iwein_H_Prag.xml" \
"texts/Iwein_J_Wien.xml" \
"texts/Iwein_K_Sigmaringen.xml" \
"texts/Iwein_l_London.xml" \
"texts/Iwein_M_Kassel.xml" \
"texts/Iwein_N_Muenchen.xml" \
"texts/Iwein_O_Wien.xml" \
"texts/Iwein_P_Koeln.xml" \
"texts/Iwein_p_Paris.xml" \
"texts/Iwein_Q_Paderborn.xml" \
"texts/Iwein_R_Privatbesitz.xml" \
"texts/Iwein_r_Rostock.xml" \
"texts/Iwein_S_Wien.xml" \
"texts/Iwein_T_Budapest.xml" \
"texts/Iwein_u_Lindau.xml" \
"texts/Iwein_U_StPaul.xml" \
"texts/Iwein_V_Kremsmuenster.xml" \
"texts/Iwein_W_Edingen.xml" \
"texts/Iwein_X1_Berlin.xml" \
"texts/Iwein_X2_KlagenfurtSchlaegel.xml" \
"texts/Iwein_Y_StFlorian.xml" \
"texts/Iwein_z_Nelahozeves.xml"

fetch_files "https://gitlab.ub.uni-heidelberg.de/editions/EditionGregorius.git" \
"texts/Gregorius_A_Rom.xml" \
"texts/Gregorius_A_Translation.xml" \
"texts/Gregorius_B_Strassburg.xml" \
"texts/Gregorius_C_Starzach.xml" \
"texts/Gregorius_D_Salzburg.xml" \
"texts/Gregorius_E_Wien.xml" \
"texts/Gregorius_G_Cologny.xml" \
"texts/Gregorius_H_Koeln.xml" \
"texts/Gregorius_J_Berlin.xml" \
"texts/Gregorius_K_Konstanz.xml" \
"texts/Gregorius_L_Krakow.xml" \
"texts/Gregorius_M_Waidhofen.xml" \
"texts/Gregorius_N_Berlin.xml" \
"texts/Gregorius_O_Trier.xml" 
