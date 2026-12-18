/**
 * Namespace `scan` (pl), translated from the English source: the Seek Scan tab.
 */

import type { Translation } from '../../types';

export default {
  'status.idle': 'Jeszcze nie odczytano.',
  'status.reading': 'Odczyt bloku fabrycznego ...',
  'status.read.scan': 'Odczytano: kamera przedstawia się jako Seek Scan.',
  'status.read.mosaic': 'Odczytano: kamera przedstawia się jako Mosaic 206x156.',
  'status.read.mixed':
    'Odczytano: cztery pola nie pasują do żadnego modelu, więc nie ma czego konwertować.',
  'status.writing': 'Zapis bloku fabrycznego — nie odłączaj kamery ...',
  'status.written': 'Zapisano i sprawdzono. Odłącz kamerę i podłącz ją ponownie.',
  'status.mismatch': 'Odczytany blok nie zgadza się z zapisanym. Zobacz komunikat nad dziennikiem.',
  'read.title': 'Odczytaj blok fabryczny',
  'read.description':
    'Odczytuje wersję firmware i blok fabryczny pod adresem `0x14020000` (64 KB, dwukrotnie; oba odczyty muszą się zgadzać). Akceptowany jest tylko firmware 3.8.1.24. **W tym kroku nic nie jest zapisywane.**',
  'read.button': 'Odczytaj kamerę',
  'read.camera': 'Firmware {version}, numer seryjny {serial}.',
  'read.noSerial': 'nie podano',
  'state.scan':
    'Wszystkie cztery pola mają wartości Seek Scan: tę kamerę można przekonwertować na Mosaic 206x156.',
  'state.mosaic':
    'Wszystkie cztery pola mają wartości Mosaic 206x156: ta kamera jest już przekonwertowana. Można ją przekonwertować z powrotem na Seek Scan.',
  'state.mixed':
    'Cztery pola nie mają ani wszystkich wartości Seek Scan, ani wszystkich wartości Mosaic, więc ta karta nie przekonwertuje tej kamery. Tabela pokazuje wartość każdego pola.',
  'fields.caption': 'Cztery pola określające model',
  'fields.field': 'Pole',
  'fields.offset': 'Przesunięcie w bloku',
  'fields.current': 'W tej kamerze',
  'fields.neither': 'żaden',
  'write.title': 'Konwertuj',
  'write.description':
    'Konwersja zmienia tylko te cztery pola; każdy inny bajt bloku, w tym numer seryjny i kalibracja, jest zapisywany z powrotem dokładnie tak, jak został odczytany. Kamera kasuje cały blok 64 KB i programuje go od nowa, po czym blok jest odczytywany i porównywany bajt po bajcie. **Ta karta zapisuje do pamięci flash.**',
  'write.toMosaic': 'Konwertuj na Mosaic',
  'write.toScan': 'Konwertuj z powrotem na Scan',
  'backup.note':
    '**Najpierw pobierz kopię zapasową: do tego czasu przyciski zapisu są wyłączone.** Zanik zasilania lub odłączenie w ciągu kilku sekund zapisu może zostawić pusty blok, a wtedy numer seryjny i kalibracja przepadają. Zachowaj plik: „Przywracanie” poniżej zapisze go z powrotem.',
  'backup.button': 'Pobierz kopię zapasową (64 KB)',
  'backup.needed': 'Pobierz kopię zapasową, aby włączyć przyciski zapisu.',
  'backup.saved': 'Pobrano kopię zapasową: {file}',
  'confirm.title': 'Potwierdź zapis',
  'confirm.text':
    'Skasować i ponownie zaprogramować teraz blok fabryczny tej kamery? Nie odłączaj jej, dopóki nie pojawi się wynik.',
  'confirm.write': 'Zapisz teraz',
  'outcome.done':
    'Zapisano, a odczytany blok jest równy zapisanemu. Odłącz kamerę i podłącz ją ponownie: program na komputerze odczytuje blok przy otwieraniu kamery.',
  'outcome.mismatch':
    'ODCZYTANY BLOK NIE ZGADZA SIĘ z zapisanym (różniące się bajty: {count}). Nie odłączaj kamery: wybierz pobraną kopię zapasową w sekcji „Przywracanie” poniżej i zapisz ją z powrotem.',
  'outcome.failed':
    'Zapis nie został ukończony: zobacz dziennik. Jeśli błąd wystąpił przy zatwierdzaniu, blok może być uszkodzony: odczytaj kamerę ponownie i użyj „Przywracania” z pobraną kopią zapasową.',
  'restore.title': 'Przywracanie z pliku kopii zapasowej',
  'restore.description':
    'Zapisuje kopię zapasową **tej** kamery z powrotem do jej bloku fabrycznego. Akceptowany jest tylko plik 64 KB, którego cztery pola mają wszystkie wartości Seek Scan lub wszystkie wartości Mosaic, a identyfikatory i numer seryjny należą do tej kamery, więc kalibracji jednej kamery nie da się zapisać do innej.',
  'restore.pick': 'Wybierz plik kopii zapasowej',
  'restore.button': 'Zapisz kopię zapasową do kamery',
  'restore.needsRead': 'Najpierw odczytaj kamerę.',
  'restore.same': 'kamera zawiera już dokładnie ten plik; nie ma nic do zapisania.',
  'restore.changes': 'zaakceptowano. Bajty, które by się zmieniły: {count}.',
  'restore.refused.size':
    'odrzucono: plik ma {length} bajtów; kopia bloku fabrycznego ma dokładnie 65536.',
  'restore.refused.header': 'odrzucono: plik nie zaczyna się od nagłówka bloku fabrycznego.',
  'restore.refused.state':
    'odrzucono: jego cztery pola nie mają wszystkich wartości Seek Scan ani wszystkich wartości Mosaic.',
  'restore.refused.identity':
    'odrzucono: plik należy do innej kamery (jego numer seryjny {fileSerial}, tej kamery {cameraSerial}).',
  'restore.refused.identityUnknown':
    'odrzucono: blok tej kamery nie zawiera numeru seryjnego, a kamera go nie podaje, więc pliku nie da się do niej dopasować.',
  log: 'Dziennik Seek Scan',
} satisfies Translation<'scan', 'pl'>;
