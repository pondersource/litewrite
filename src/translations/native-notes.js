// Apart from the other texts, because the Atomic version does not use these.
const lang = (navigator.language || navigator.browserLanguage).slice(0, 2)

const translations = {
  en: {
    old: n => n === 1
      ? 'One note is saved in an older way that few other apps can open.'
      : n + ' notes are saved in an older way that few other apps can open.',
    convert: 'Convert',
    converting: (i, n) => 'Converting ' + i + ' of ' + n + ' …',
    stayed: n => n === 1
      ? 'One note could not be converted and stays as it was.'
      : n + ' notes could not be converted and stay as they were.',
    unsent: n => n === 1
      ? 'The changes in one note are only on this device for now.'
      : 'The changes in ' + n + ' notes are only on this device for now.',
    refused: n => n === 1
      ? 'Your storage did not accept one note. It is only on this device.'
      : 'Your storage did not accept ' + n + ' notes. They are only on this device.',
    undeleted: n => n === 1
      ? 'Your storage did not delete one note, so it is back.'
      : 'Your storage did not delete ' + n + ' notes, so they are back.',
    failed: 'Your last change could not be saved. Copy the text to be sure.'
  },
  de: {
    old: n => n === 1
      ? 'Eine Notiz ist auf eine ältere Art gespeichert, die nur wenige andere Apps öffnen können.'
      : n + ' Notizen sind auf eine ältere Art gespeichert, die nur wenige andere Apps öffnen können.',
    convert: 'Umwandeln',
    converting: (i, n) => i + ' von ' + n + ' wird umgewandelt …',
    stayed: n => n === 1
      ? 'Eine Notiz konnte nicht umgewandelt werden und bleibt, wie sie war.'
      : n + ' Notizen konnten nicht umgewandelt werden und bleiben, wie sie waren.',
    unsent: n => n === 1
      ? 'Die Änderungen in einer Notiz sind vorerst nur auf diesem Gerät.'
      : 'Die Änderungen in ' + n + ' Notizen sind vorerst nur auf diesem Gerät.',
    refused: n => n === 1
      ? 'Dein Speicher hat eine Notiz nicht angenommen. Sie ist nur auf diesem Gerät.'
      : 'Dein Speicher hat ' + n + ' Notizen nicht angenommen. Sie sind nur auf diesem Gerät.',
    undeleted: n => n === 1
      ? 'Dein Speicher hat eine Notiz nicht gelöscht, darum ist sie wieder da.'
      : 'Dein Speicher hat ' + n + ' Notizen nicht gelöscht, darum sind sie wieder da.',
    failed: 'Deine letzte Änderung konnte nicht gespeichert werden. Kopiere den Text zur Sicherheit.'
  },
  fr: {
    old: n => n === 1
      ? 'Une note est enregistrée dans un ancien format que peu d’autres applications peuvent ouvrir.'
      : n + ' notes sont enregistrées dans un ancien format que peu d’autres applications peuvent ouvrir.',
    convert: 'Convertir',
    converting: (i, n) => 'Conversion de ' + i + ' sur ' + n + ' …',
    stayed: n => n === 1
      ? 'Une note n’a pas pu être convertie et reste telle quelle.'
      : n + ' notes n’ont pas pu être converties et restent telles quelles.',
    unsent: n => n === 1
      ? 'Les modifications d’une note sont pour l’instant seulement sur cet appareil.'
      : 'Les modifications de ' + n + ' notes sont pour l’instant seulement sur cet appareil.',
    refused: n => n === 1
      ? 'Votre stockage n’a pas accepté une note. Elle est seulement sur cet appareil.'
      : 'Votre stockage n’a pas accepté ' + n + ' notes. Elles sont seulement sur cet appareil.',
    undeleted: n => n === 1
      ? 'Votre stockage n’a pas supprimé une note, elle est donc de retour.'
      : 'Votre stockage n’a pas supprimé ' + n + ' notes, elles sont donc de retour.',
    failed: 'Votre dernière modification n’a pas pu être enregistrée. Copiez le texte par précaution.'
  },
  ru: {
    old: n => 'Заметки в старом формате, который открывают лишь немногие приложения: ' + n + '.',
    convert: 'Преобразовать',
    converting: (i, n) => 'Преобразование: ' + i + ' из ' + n + ' …',
    stayed: n => 'Не удалось преобразовать, оставлены без изменений: ' + n + '.',
    unsent: n => 'Заметки с изменениями, которые пока есть только на этом устройстве: ' + n + '.',
    refused: n => 'Хранилище не приняло заметки, они есть только на этом устройстве: ' + n + '.',
    undeleted: n => 'Хранилище не удалило заметки, поэтому они вернулись: ' + n + '.',
    failed: 'Не удалось сохранить последнее изменение. Скопируйте текст на всякий случай.'
  }
}

module.exports = translations[lang] || translations.en
