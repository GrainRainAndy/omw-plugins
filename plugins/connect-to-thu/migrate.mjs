import {openFavorites} from './file-favorites.mjs';
import {ensureSubmissionSchema} from './submission.mjs';

export function migrate({dataDirectory}){
  const db=openFavorites(dataDirectory);
  try{
    ensureSubmissionSchema(db);
    db.exec('PRAGMA user_version=1');
  }finally{db.close();}
}
